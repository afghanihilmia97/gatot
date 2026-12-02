from __future__ import annotations

import datetime
import os
import shutil
import subprocess
import tempfile
import threading
import time
import wave
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path

import cv2
import numpy as np
import pyautogui
import sounddevice as sd
from PyQt6.QtCore import Qt, QTimer, pyqtSignal
from PyQt6.QtGui import QColor, QFont, QImage, QPainter, QPixmap
from PyQt6.QtWidgets import (
    QComboBox,
    QFileDialog,
    QFrame,
    QHBoxLayout,
    QLabel,
    QListWidget,
    QListWidgetItem,
    QMainWindow,
    QMessageBox,
    QPushButton,
    QSlider,
    QVBoxLayout,
    QWidget,
)


_STYLE = """
QMainWindow, QWidget { background: #181818; color: #eeeeee; }
QFrame#panel { background: #222222; border: 1px solid #333333; }
QLabel#heading { color: #bbbbbb; font-weight: bold; }
QListWidget, QComboBox {
    background: #151515; border: 1px solid #3a3a3a; padding: 5px;
}
QPushButton {
    background: #303030; border: 1px solid #4a4a4a; border-radius: 3px;
    padding: 6px 10px;
}
QPushButton:hover { background: #3c3c3c; }
QPushButton:disabled { color: #777777; }
QSlider::groove:horizontal { height: 5px; background: #444444; }
QSlider::handle:horizontal {
    background: #f05a28; width: 12px; margin: -4px 0; border-radius: 6px;
}
"""


@dataclass
class Source:
    name: str
    kind: str
    path: str | None = None
    visible: bool = True


@dataclass
class Scene:
    name: str
    sources: list[Source] = field(default_factory=list)


@lru_cache(maxsize=64)
def _read_overlay(path: str) -> np.ndarray | None:
    return cv2.imread(path, cv2.IMREAD_UNCHANGED)


def _temporary_path(directory: Path, prefix: str, suffix: str) -> Path:
    descriptor, path = tempfile.mkstemp(prefix=prefix, suffix=suffix, dir=directory)
    os.close(descriptor)
    return Path(path)


def _compose_frame(frame: np.ndarray, sources: list[Source]) -> np.ndarray:
    if not any(source.kind == "display" and source.visible for source in sources):
        frame[:] = 0
        return frame

    height, width = frame.shape[:2]
    for source in sources:
        if source.kind != "image" or not source.visible or not source.path:
            continue
        overlay = _read_overlay(source.path)
        if overlay is None:
            continue
        max_width = max(1, width // 4)
        scale = min(max_width / overlay.shape[1], height / overlay.shape[0], 1.0)
        overlay = cv2.resize(
            overlay,
            (max(1, int(overlay.shape[1] * scale)),
             max(1, int(overlay.shape[0] * scale))),
            interpolation=cv2.INTER_AREA,
        )
        overlay_height, overlay_width = overlay.shape[:2]
        x = max(0, width - overlay_width - 24)
        y = 24
        region = frame[y:y + overlay_height, x:x + overlay_width]
        if overlay.shape[2] == 4:
            alpha = overlay[:, :, 3:4].astype(np.float32) / 255
            region[:] = (
                overlay[:, :, :3] * alpha + region * (1 - alpha)
            ).astype(np.uint8)
        else:
            region[:] = overlay
    return frame


def _capture_frame(sources: list[Source]) -> np.ndarray:
    rgb = np.asarray(pyautogui.screenshot())
    frame = cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
    return _compose_frame(frame, sources)


class _Recorder(threading.Thread):
    def __init__(
        self,
        path: Path,
        sources: list[Source],
        audio_device: int | None,
        audio_muted: bool,
        audio_gain: float,
        fps: int = 30,
    ):
        super().__init__(daemon=True)
        self.path = path
        self.sources = sources
        self.audio_device = audio_device
        self.audio_muted = audio_muted
        self.audio_gain = audio_gain
        self.fps = fps
        self.stop_event = threading.Event()
        self.error: str | None = None
        self.audio_level_callback = None
        self.completed_callback = None

    def stop(self):
        self.stop_event.set()

    def run(self):
        video_path = _temporary_path(self.path.parent, ".capture_", ".mp4")
        audio_path: Path | None = None
        merged_path: Path | None = None
        audio_stream = None
        audio_file = None
        writer = None
        try:
            first = _capture_frame(self.sources)
            height, width = first.shape[:2]
            width -= width % 2
            height -= height % 2
            first = first[:height, :width]
            writer = cv2.VideoWriter(
                str(video_path),
                cv2.VideoWriter_fourcc(*"mp4v"),
                self.fps,
                (width, height),
            )
            if not writer.isOpened():
                raise RuntimeError("Tidak dapat membuka encoder video MP4.")

            if self.audio_device is not None:
                audio_path = _temporary_path(
                    self.path.parent, ".audio_", ".wav"
                )
                audio_file = wave.open(str(audio_path), "wb")
                audio_file.setnchannels(1)
                audio_file.setsampwidth(2)
                audio_file.setframerate(44100)

                def on_audio(indata, frames, timing, status):
                    samples = indata[:, 0].astype(np.float32)
                    level = min(100.0, float(np.sqrt(np.mean(samples ** 2)) / 327.68))
                    if self.audio_level_callback:
                        self.audio_level_callback(level)
                    if self.audio_muted:
                        samples.fill(0)
                    else:
                        samples *= self.audio_gain
                    audio_file.writeframesraw(
                        np.clip(samples, -32768, 32767).astype(np.int16).tobytes()
                    )

                audio_stream = sd.InputStream(
                    device=self.audio_device,
                    samplerate=44100,
                    channels=1,
                    dtype="int16",
                    callback=on_audio,
                )
                audio_stream.start()

            period = 1 / self.fps
            next_frame = time.perf_counter()
            while not self.stop_event.is_set():
                frame = _capture_frame(self.sources)
                if frame.shape[:2] != (height, width):
                    frame = cv2.resize(frame, (width, height))
                writer.write(frame)
                next_frame += period
                self.stop_event.wait(max(0, next_frame - time.perf_counter()))
        except Exception as exc:
            self.error = str(exc)
        finally:
            if audio_stream is not None:
                try:
                    audio_stream.stop()
                except Exception as exc:
                    if self.error is None:
                        self.error = f"Gagal menghentikan input audio: {exc}"
                try:
                    audio_stream.close()
                except Exception as exc:
                    if self.error is None:
                        self.error = f"Gagal menutup input audio: {exc}"
            if audio_file is not None:
                try:
                    audio_file.close()
                except Exception as exc:
                    if self.error is None:
                        self.error = f"Gagal menyimpan audio: {exc}"
            if writer is not None:
                writer.release()

        if not self.error and video_path.exists():
            try:
                if audio_path is not None and audio_path.exists():
                    ffmpeg = shutil.which("ffmpeg")
                    if ffmpeg:
                        merged_path = _temporary_path(
                            self.path.parent, ".merged_", ".mp4"
                        )
                        result = subprocess.run(
                            [
                                ffmpeg, "-y", "-i", str(video_path), "-i",
                                str(audio_path), "-c:v", "copy", "-c:a", "aac",
                                "-shortest", "-movflags", "+faststart", str(merged_path),
                            ],
                            capture_output=True,
                            text=True,
                            timeout=120,
                        )
                        if result.returncode != 0:
                            os.replace(video_path, self.path)
                            self.error = (
                                "Video tersimpan tanpa audio gabungan. "
                                f"Audio tetap tersedia di {audio_path}. "
                                f"FFmpeg: {result.stderr[-1000:]}"
                            )
                        else:
                            os.replace(merged_path, self.path)
                            audio_path.unlink()
                    else:
                        os.replace(video_path, self.path)
                else:
                    os.replace(video_path, self.path)
            except Exception as exc:
                self.error = f"Gagal menyelesaikan rekaman: {exc}"
        if video_path.exists():
            video_path.unlink()
        if merged_path is not None and merged_path.exists():
            merged_path.unlink()

        if self.completed_callback:
            self.completed_callback(
                self.error,
                str(audio_path) if audio_path is not None and audio_path.exists() else None,
            )


class RecordingStudio(QMainWindow):
    recording_finished = pyqtSignal(object, object)
    audio_level_changed = pyqtSignal(float)

    def __init__(self, parent=None):
        super().__init__(parent)
        self.setWindowTitle("MARK Capture Studio")
        self.setMinimumSize(1000, 680)
        self.resize(1280, 800)
        self.setStyleSheet(_STYLE)
        self.scenes = [Scene("Scene 1", [Source("Display Capture", "display")])]
        self._selected_scene = 0
        self._recorder: _Recorder | None = None
        self._started_at = 0.0

        root = QWidget()
        layout = QVBoxLayout(root)
        layout.setContentsMargins(10, 10, 10, 10)
        layout.setSpacing(8)
        self.setCentralWidget(root)

        header = QHBoxLayout()
        title = QLabel("MARK CAPTURE STUDIO")
        title.setFont(QFont("Segoe UI", 15, QFont.Weight.Bold))
        title.setStyleSheet("color: #f05a28;")
        header.addWidget(title)
        header.addStretch()
        self.status_label = QLabel("Siap")
        header.addWidget(self.status_label)
        layout.addLayout(header)

        workspace = QHBoxLayout()
        workspace.setSpacing(8)
        workspace.addWidget(self._build_sources_panel(), 1)
        workspace.addWidget(self._build_preview_panel(), 3)
        layout.addLayout(workspace, 1)
        layout.addWidget(self._build_mixer_panel())
        layout.addLayout(self._build_controls())

        self._preview_timer = QTimer(self)
        self._preview_timer.timeout.connect(self._refresh_preview)
        self._preview_timer.start(400)
        self._elapsed_timer = QTimer(self)
        self._elapsed_timer.timeout.connect(self._update_elapsed)
        self.recording_finished.connect(self._on_recording_finished)
        self.audio_level_changed.connect(self._update_audio_meter)
        self._refresh_scene_list()
        self._refresh_sources_list()
        self._refresh_preview()

    def _panel(self, title: str) -> tuple[QFrame, QVBoxLayout]:
        panel = QFrame()
        panel.setObjectName("panel")
        layout = QVBoxLayout(panel)
        label = QLabel(title.upper())
        label.setObjectName("heading")
        layout.addWidget(label)
        return panel, layout

    def _build_sources_panel(self) -> QWidget:
        panel = QWidget()
        layout = QVBoxLayout(panel)
        layout.setContentsMargins(0, 0, 0, 0)
        layout.setSpacing(8)
        scene_panel, scene_layout = self._panel("Scenes")
        self.scene_list = QListWidget()
        self.scene_list.currentRowChanged.connect(self._select_scene)
        scene_layout.addWidget(self.scene_list)
        scene_buttons = QHBoxLayout()
        add_scene = QPushButton("+")
        add_scene.clicked.connect(self._add_scene)
        remove_scene = QPushButton("−")
        remove_scene.clicked.connect(self._remove_scene)
        scene_buttons.addWidget(add_scene)
        scene_buttons.addWidget(remove_scene)
        scene_layout.addLayout(scene_buttons)
        layout.addWidget(scene_panel, 1)

        source_panel, source_layout = self._panel("Sources")
        self.source_list = QListWidget()
        self.source_list.itemChanged.connect(self._source_visibility_changed)
        source_layout.addWidget(self.source_list)
        source_buttons = QHBoxLayout()
        add_display = QPushButton("+ Display")
        add_display.clicked.connect(self._add_display_source)
        add_image = QPushButton("+ Image")
        add_image.clicked.connect(self._add_image_source)
        remove_source = QPushButton("−")
        remove_source.clicked.connect(self._remove_source)
        source_buttons.addWidget(add_display)
        source_buttons.addWidget(add_image)
        source_buttons.addWidget(remove_source)
        source_layout.addLayout(source_buttons)
        layout.addWidget(source_panel, 1)
        return panel

    def _build_preview_panel(self) -> QWidget:
        panel, layout = self._panel("Preview")
        self.preview = QLabel("Preview layar aktif")
        self.preview.setAlignment(Qt.AlignmentFlag.AlignCenter)
        self.preview.setMinimumSize(480, 280)
        self.preview.setStyleSheet("background: #0d0d0d; color: #888888;")
        layout.addWidget(self.preview, 1)
        note = QLabel("Preview hanya ditampilkan saat jendela Studio terbuka.")
        note.setStyleSheet("color: #999999;")
        layout.addWidget(note)
        return panel

    def _build_mixer_panel(self) -> QWidget:
        panel, layout = self._panel("Audio Mixer")
        row = QHBoxLayout()
        row.addWidget(QLabel("Mikrofon"))
        self.audio_device = QComboBox()
        self.audio_device.addItem("Nonaktif (video saja)", None)
        try:
            for index, device in enumerate(sd.query_devices()):
                if device["max_input_channels"] > 0:
                    self.audio_device.addItem(
                        f'{device["name"]} ({device["max_input_channels"]} ch)',
                        index,
                    )
        except Exception as exc:
            self.status_label.setText(f"Daftar audio tidak tersedia: {exc}")
        row.addWidget(self.audio_device, 2)
        self.audio_meter = QProgressPlaceholder()
        row.addWidget(self.audio_meter, 2)
        row.addWidget(QLabel("Gain"))
        self.audio_gain = QSlider(Qt.Orientation.Horizontal)
        self.audio_gain.setRange(0, 200)
        self.audio_gain.setValue(100)
        row.addWidget(self.audio_gain, 2)
        self.audio_gain_label = QLabel("100%")
        self.audio_gain.valueChanged.connect(
            lambda value: self.audio_gain_label.setText(f"{value}%")
        )
        row.addWidget(self.audio_gain_label)
        self.mute_button = QPushButton("Mute")
        self.mute_button.setCheckable(True)
        self.mute_button.toggled.connect(
            lambda muted: self.mute_button.setText("Muted" if muted else "Mute")
        )
        row.addWidget(self.mute_button)
        layout.addLayout(row)
        hint = QLabel(
            "Jika FFmpeg tidak terpasang, rekaman mikrofon disimpan sebagai file WAV terpisah."
        )
        hint.setStyleSheet("color: #999999;")
        layout.addWidget(hint)
        return panel

    def _build_controls(self) -> QHBoxLayout:
        row = QHBoxLayout()
        self.elapsed_label = QLabel("00:00:00")
        self.elapsed_label.setStyleSheet("color: #bbbbbb; font-weight: bold;")
        row.addWidget(self.elapsed_label)
        row.addStretch()
        self.record_button = QPushButton("●  Mulai Rekam")
        self.record_button.setStyleSheet(
            "QPushButton { background: #b83424; border-color: #d54834; }"
            "QPushButton:hover { background: #d54834; }"
        )
        self.record_button.clicked.connect(self._start_recording)
        row.addWidget(self.record_button)
        self.stop_button = QPushButton("■  Stop")
        self.stop_button.setEnabled(False)
        self.stop_button.clicked.connect(self._stop_recording)
        row.addWidget(self.stop_button)
        return row

    def _refresh_scene_list(self):
        self.scene_list.blockSignals(True)
        self.scene_list.clear()
        for scene in self.scenes:
            self.scene_list.addItem(scene.name)
        self.scene_list.setCurrentRow(self._selected_scene)
        self.scene_list.blockSignals(False)

    def _refresh_sources_list(self):
        self.source_list.blockSignals(True)
        self.source_list.clear()
        for source in self.scenes[self._selected_scene].sources:
            item = QListWidgetItem(source.name)
            item.setData(Qt.ItemDataRole.UserRole, source)
            item.setFlags(item.flags() | Qt.ItemFlag.ItemIsUserCheckable)
            item.setCheckState(
                Qt.CheckState.Checked if source.visible else Qt.CheckState.Unchecked
            )
            self.source_list.addItem(item)
        self.source_list.blockSignals(False)
        self._refresh_preview()

    def _select_scene(self, row: int):
        if 0 <= row < len(self.scenes):
            self._selected_scene = row
            self._refresh_sources_list()

    def _add_scene(self):
        self.scenes.append(Scene(f"Scene {len(self.scenes) + 1}", [
            Source("Display Capture", "display")
        ]))
        self._selected_scene = len(self.scenes) - 1
        self._refresh_scene_list()
        self._refresh_sources_list()

    def _remove_scene(self):
        if len(self.scenes) == 1:
            QMessageBox.information(self, "Scenes", "Minimal satu scene harus tersedia.")
            return
        del self.scenes[self._selected_scene]
        self._selected_scene = min(self._selected_scene, len(self.scenes) - 1)
        self._refresh_scene_list()
        self._refresh_sources_list()

    def _add_display_source(self):
        sources = self.scenes[self._selected_scene].sources
        if any(source.kind == "display" for source in sources):
            QMessageBox.information(self, "Sources", "Scene ini sudah memiliki Display Capture.")
            return
        sources.append(Source("Display Capture", "display"))
        self._refresh_sources_list()

    def _add_image_source(self):
        path, _ = QFileDialog.getOpenFileName(
            self, "Pilih gambar", "", "Images (*.png *.jpg *.jpeg *.bmp *.webp)"
        )
        if path:
            self.scenes[self._selected_scene].sources.append(
                Source(Path(path).name, "image", path)
            )
            self._refresh_sources_list()

    def _remove_source(self):
        row = self.source_list.currentRow()
        sources = self.scenes[self._selected_scene].sources
        if 0 <= row < len(sources):
            del sources[row]
            self._refresh_sources_list()

    def _source_visibility_changed(self, item: QListWidgetItem):
        source = item.data(Qt.ItemDataRole.UserRole)
        if source is not None:
            source.visible = item.checkState() == Qt.CheckState.Checked
            self._refresh_preview()

    def _refresh_preview(self):
        if self._recorder and self._recorder.is_alive():
            return
        try:
            frame = _capture_frame(self.scenes[self._selected_scene].sources)
            rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            height, width = rgb.shape[:2]
            image = QImage(
                rgb.data, width, height, rgb.strides[0], QImage.Format.Format_RGB888
            ).copy()
            self.preview.setPixmap(
                QPixmap.fromImage(image).scaled(
                    self.preview.size(),
                    Qt.AspectRatioMode.KeepAspectRatio,
                    Qt.TransformationMode.SmoothTransformation,
                )
            )
        except Exception as exc:
            self.preview.setText(f"Preview tidak tersedia: {exc}")

    def _start_recording(self):
        default_name = datetime.datetime.now().strftime("Recording_%Y%m%d_%H%M%S.mp4")
        path, _ = QFileDialog.getSaveFileName(
            self, "Simpan rekaman", str(Path.home() / "Videos" / default_name),
            "MP4 Video (*.mp4)",
        )
        if not path:
            return
        output = Path(path)
        if output.suffix.lower() != ".mp4":
            output = output.with_suffix(".mp4")
        try:
            output.parent.mkdir(parents=True, exist_ok=True)
        except OSError as exc:
            QMessageBox.critical(self, "Kesalahan penyimpanan", str(exc))
            return
        device = self.audio_device.currentData()
        self._recorder = _Recorder(
            output,
            [Source(s.name, s.kind, s.path, s.visible)
             for s in self.scenes[self._selected_scene].sources],
            device,
            self.mute_button.isChecked(),
            self.audio_gain.value() / 100,
        )
        self._recorder.audio_level_callback = self.audio_level_changed.emit
        self._recorder.completed_callback = self.recording_finished.emit
        self._recorder.start()
        self._started_at = time.monotonic()
        self._elapsed_timer.start(500)
        self.record_button.setEnabled(False)
        self.stop_button.setEnabled(True)
        self.status_label.setText(f"Merekam: {output.name}")
        self._preview_timer.stop()

    def _stop_recording(self):
        if self._recorder:
            self._recorder.stop()
            self.stop_button.setEnabled(False)
            self.status_label.setText("Menyimpan rekaman…")

    def _update_elapsed(self):
        elapsed = max(0, int(time.monotonic() - self._started_at))
        hours, remainder = divmod(elapsed, 3600)
        minutes, seconds = divmod(remainder, 60)
        self.elapsed_label.setText(f"{hours:02d}:{minutes:02d}:{seconds:02d}")

    def _update_audio_meter(self, level: float):
        self.audio_meter.set_level(level)

    def _on_recording_finished(self, error, separate_audio):
        self._elapsed_timer.stop()
        self.record_button.setEnabled(True)
        self.stop_button.setEnabled(False)
        self._preview_timer.start(400)
        if error:
            self.status_label.setText("Gagal menyelesaikan rekaman")
            QMessageBox.critical(self, "Kesalahan rekaman", str(error))
        else:
            self.status_label.setText("Rekaman selesai")
            if separate_audio:
                QMessageBox.information(
                    self, "Rekaman selesai",
                    f"Audio belum digabung karena FFmpeg tidak tersedia.\n"
                    f"File audio: {separate_audio}",
                )
        self._recorder = None
        self._refresh_preview()

    def closeEvent(self, event):
        if self._recorder and self._recorder.is_alive():
            answer = QMessageBox.question(
                self,
                "Rekaman masih berjalan",
                "Hentikan dan simpan rekaman sebelum menutup Studio?",
            )
            if answer != QMessageBox.StandardButton.Yes:
                event.ignore()
                return
            self._recorder.stop()
            self._recorder.join(timeout=10)
            if self._recorder.is_alive():
                QMessageBox.warning(
                    self,
                    "Rekaman masih disimpan",
                    "Studio belum bisa ditutup sampai proses penyimpanan selesai.",
                )
                event.ignore()
                return
        event.accept()


class QProgressPlaceholder(QWidget):
    def __init__(self, parent=None):
        super().__init__(parent)
        self._level = 0
        self.setMinimumHeight(22)

    def set_level(self, level: float):
        self._level = max(0, min(100, int(level)))
        self.update()

    def paintEvent(self, event):
        painter = QPainter(self)
        painter.fillRect(self.rect(), Qt.GlobalColor.darkGray)
        width = int(self.width() * self._level / 100)
        color = "#52c41a" if self._level < 75 else "#f05a28"
        painter.fillRect(0, 0, width, self.height(), QColor(color))


def open_recording_studio(parent=None) -> RecordingStudio:
    window = RecordingStudio(parent)
    window.show()
    window.raise_()
    window.activateWindow()
    return window
