"""Regression tests for PRs that only refresh release metadata or checksums."""
from copy import deepcopy
import json
import unittest

from manual import MODEL, check_review, guide_html, validate_model


class ManualReview(unittest.TestCase):
    def setUp(self):
        self.base = json.loads(MODEL.read_text(encoding="utf-8"))
        self.model = deepcopy(self.base)
        self.model["review"]["fingerprint"] = "changed-runtime"

    def test_stale_review(self):
        with self.assertRaisesRegex(ValueError, "review.scope"):
            check_review(self.base, self.model, ["index.html"])

    def test_release_only(self):
        self.model["review"]["scope"] = "New review"
        self.model["previousReleases"].insert(0, self.base["release"])
        self.model["release"]["build"] += 1
        self.model["specificationNotes"] += "Only developer notes changed"
        with self.assertRaisesRegex(ValueError, "public guide"):
            check_review(self.base, self.model, ["index.html"])

    def test_workflow_only_still_requires_review(self):
        self.model["review"] = deepcopy(self.base["review"])
        self.model["development"]["recommendation"] += " changed"
        with self.assertRaisesRegex(ValueError, "review.scope"):
            check_review(self.base, self.model, ["docs/product.json"])

    def test_preview_needs_explicit_handoff(self):
        self.model["development"]["routes"]["preview"]["resume"] = "そのまま公開します。"
        with self.assertRaisesRegex(ValueError, "workflow"):
            validate_model(self.model)

    def test_data_change_requires_relevant_text(self):
        self.model["review"]["scope"] = "New review"
        self.model["features"][0]["detail"] += " unrelated"
        with self.assertRaisesRegex(ValueError, "dataPractices"):
            check_review(self.base, self.model, ["index.html"], data_changed=True)
        self.model["dataPractices"]["network"]["text"] += " updated"
        check_review(self.base, self.model, ["index.html"], data_changed=True)

    def test_visual_metadata_is_not_a_text_change(self):
        self.model["review"]["scope"] = "New review"
        self.model["features"][0]["icon"] = "keyboard"
        with self.assertRaisesRegex(ValueError, "public guide"):
            check_review(self.base, self.model, ["index.html"])

    def test_renamed_chapter_updates_contents_and_body(self):
        self.model["basicsGuide"]["sync"]["title"] = "New heading"
        page = guide_html(self.model)
        self.assertIn('<a href="#sync"><span><strong>New heading</strong>', page)
        self.assertIn("<h2>New heading</h2>", page)

    def test_metronome_requires_relevant_chapter(self):
        self.model["review"]["scope"] = "New review"
        self.model["features"][0]["detail"] += " unrelated"
        with self.assertRaisesRegex(ValueError, "metronomeGuide"):
            check_review(self.base, self.model, ["audio/metronome.js"])
        self.model["metronomeGuide"]["items"][0]["text"] += " updated"
        check_review(self.base, self.model, ["audio/metronome.js"])

    def test_sync_requires_relevant_chapter(self):
        self.model["review"]["scope"] = "New review"
        self.model["features"][0]["detail"] += " unrelated"
        self.model["basicsGuide"]["practice"]["items"][0]["text"] += " unrelated"
        paths = ["learning/peer-session.mjs", "basics/calibration.mjs", "basics/output-timing.mjs", "audio/output-timing.mjs"]
        for path in paths:
            with self.subTest(path=path), self.assertRaisesRegex(ValueError, "sync or technology"):
                check_review(self.base, self.model, [path])
        self.model["basicsGuide"]["sync"]["items"][0]["text"] += " updated"
        check_review(self.base, self.model, paths)


if __name__ == "__main__":
    unittest.main()
