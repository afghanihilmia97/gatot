import tempfile
import unittest
from pathlib import Path

import cv2
import numpy as np

from actions.recording_studio import Scene, Source, _compose_frame


class ComposeFrameTests(unittest.TestCase):
    def test_hidden_display_source_produces_black_frame(self):
        frame = np.full((40, 60, 3), 255, dtype=np.uint8)

        result = _compose_frame(frame, [Source("Display", "display", visible=False)])

        self.assertFalse(np.any(result))

    def test_image_source_is_composited_into_display_frame(self):
        frame = np.zeros((80, 100, 3), dtype=np.uint8)
        with tempfile.TemporaryDirectory() as directory:
            image_path = Path(directory) / "overlay.png"
            overlay = np.full((20, 20, 3), (0, 0, 255), dtype=np.uint8)
            self.assertTrue(cv2.imwrite(str(image_path), overlay))

            result = _compose_frame(
                frame,
                [
                    Source("Display", "display"),
                    Source("Logo", "image", str(image_path)),
                ],
            )

        self.assertEqual(tuple(result[24, 56]), (0, 0, 255))
        self.assertEqual(tuple(result[0, 0]), (0, 0, 0))

    def test_scene_keeps_its_sources(self):
        display = Source("Display", "display")
        scene = Scene("Intro", [display])

        self.assertEqual(scene.name, "Intro")
        self.assertIs(scene.sources[0], display)


if __name__ == "__main__":
    unittest.main()
