"""Regression tests for PRs that only refresh release metadata or checksums."""
from copy import deepcopy
import json
import unittest

from manual import (MODEL, app_guide_href, check_review, guide_html, guide_plan, specification,
                    validate_model, validate_separation, lab_files, sync_app, ROOT)


class ManualReview(unittest.TestCase):
    def setUp(self):
        self.base = json.loads(MODEL.read_text(encoding="utf-8"))
        self.model = deepcopy(self.base)
        self.model["review"]["fingerprint"] = "changed-runtime"

    def test_retired_labs_hide_home_entry_and_drop_project_qrs(self):
        home = (ROOT / "index.html").read_text()
        programs = self.model["featureAvailability"]["lab"]
        for program in programs:
            for other in programs:
                other["status"] = "終了"
            for status in ("公開", "評価", "採用", "不採用", "終了"):
                program["status"] = status
                active = status in ("公開", "評価")
                self.assertEqual('href="./lab/"' in sync_app(home, self.model), active)
                files = lab_files(self.model)
                for other in programs:
                    for view in other["views"]:
                        path = ROOT / "lab/qr" / (view["id"] + ".svg")
                        self.assertEqual(path in files, active and other is program)
        self.model["featureAvailability"]["lab"].clear()
        self.assertNotIn('href="./lab/"', sync_app(home, self.model))

    def test_duplicate_lab_view(self):
        views = self.model["featureAvailability"]["lab"][0]["views"]
        views.append(views[0])
        with self.assertRaisesRegex(ValueError, "LAB identifiers"):
            lab_files(self.model)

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

    def test_workflow_requires_approval_and_distinct_commands(self):
        for key, field, replacement in (
            ("normal", "command", "Codex"),
            ("lab", "command", "【プレビュー】"),
            ("implement", "command", "【開発】"),
            ("normal", "text", "検証で終了します。"),
            ("lab", "text", "そのまま公開します。"),
            ("implement", "text", "最終検証・正式公開・公開確認を行います。"),
        ):
            with self.subTest(route=key, field=field):
                model = deepcopy(self.base)
                model["development"]["routes"][key][field] = replacement
                with self.assertRaisesRegex(ValueError, "workflow"):
                    validate_model(model)

    def test_workflow_requires_handoff_and_starting_revision(self):
        d = self.model["development"]
        for item in [d["phases"][3], *d["checks"]]:
            with self.subTest(item=item["title"]):
                original = item["text"]
                item["text"] = "自動的に進めます。"
                with self.assertRaisesRegex(ValueError, "workflow"):
                    validate_model(self.model)
                item["text"] = original
        self.model["services"][0]["items"].pop(1)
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
        self.model["guide"]["sync"]["title"] = "New heading"
        page = guide_html(self.model)
        self.assertIn('<strong>New heading</strong>', page)
        self.assertIn("<h2>New heading</h2>", page)

    def test_metronome_requires_relevant_chapter(self):
        self.model["review"]["scope"] = "New review"
        self.model["features"][0]["detail"] += " unrelated"
        with self.assertRaisesRegex(ValueError, "metronomeGuide"):
            check_review(self.base, self.model, ["audio/metronome.js"])
        self.model["metronomeGuide"]["items"][0]["text"] += " updated"
        with self.assertRaisesRegex(ValueError, "guideUnchangedReason"):
            check_review(self.base, self.model, ["audio/metronome.js"])
        self.model["guide"]["technology"]["items"][3]["text"] += " updated"
        check_review(self.base, self.model, ["audio/metronome.js"])

    def test_sync_requires_relevant_chapter(self):
        self.model["review"]["scope"] = "New review"
        self.model["features"][0]["detail"] += " unrelated"
        self.model["basicsGuide"]["practice"]["items"][0]["text"] += " unrelated"
        paths = ["learning/peer-session.mjs", "basics/calibration.mjs", "basics/output-timing.mjs", "audio/output-timing.mjs"]
        for path in paths:
            with self.subTest(path=path), self.assertRaisesRegex(ValueError, "sync or technology"):
                check_review(self.base, self.model, [path])
        self.model["features"][0]["summary"] += " unrelated"
        self.model["basicsGuide"]["sync"]["items"][0]["text"] += " updated"
        with self.assertRaisesRegex(ValueError, "guideUnchangedReason"):
            check_review(self.base, self.model, paths)
        self.model["guide"]["sync"]["items"][3]["text"] += " updated"
        check_review(self.base, self.model, paths)

    def test_privacy_change_cannot_be_waived(self):
        self.model["review"].update(scope="New review", unchangedReason="ignored")
        with self.assertRaisesRegex(ValueError, "dataPractices"):
            check_review(self.base, self.model, ["index.html"], data_changed=True)

    def test_help_only_review_requires_new_reason(self):
        self.model["review"].update(scope="New review", guideUnchangedReason="Button label only")
        self.model["metronomeGuide"]["items"][0]["text"] += " updated"
        check_review(self.base, self.model, ["audio/metronome.js"])
        self.base["review"]["guideUnchangedReason"] = "Button label only"
        with self.assertRaisesRegex(ValueError, "guideUnchangedReason"):
            check_review(self.base, self.model, ["audio/metronome.js"])

    def test_guide_only_revision_changes_link_without_release(self):
        self.model["review"] = deepcopy(self.base["review"])
        self.model["guide"]["sync"]["items"][1]["text"] += " updated"
        self.assertNotEqual(app_guide_href(self.model), app_guide_href(self.base))
        with self.assertRaisesRegex(ValueError, "review.scope"):
            check_review(self.base, self.model, ["docs/product.json"])

    def test_intro_requires_its_own_text(self):
        paragraphs = self.model["guide"]["purpose"]["paragraphs"]
        paragraphs.append(self.model["features"][0]["summary"])
        with self.assertRaisesRegex(ValueError, "Duplicate paragraph"):
            validate_model(self.model)
        paragraphs.clear()
        with self.assertRaisesRegex(ValueError, "Missing introduction"):
            validate_model(self.model)

    def test_duplicate_summary_and_missing_status(self):
        self.model["features"][0]["summary"] = self.model["features"][1]["summary"]
        with self.assertRaisesRegex(ValueError, "Duplicate paragraph"):
            validate_model(self.model)
        self.model = deepcopy(self.base)
        self.model["featureAvailability"]["sightSinging"] = not self.model["featureAvailability"]["sightSinging"]
        with self.assertRaisesRegex(ValueError, "availability"):
            validate_model(self.model)

    def test_instructions_stay_in_spec_not_guide(self):
        text = self.model["metronomeGuide"]["items"][0]["text"]
        self.assertIn(text, specification(self.model))
        self.assertNotIn("metronome", [key for key, _, _ in guide_plan(self.model)])
        validate_separation(self.model, guide_html(self.model))
        self.model["features"][0]["summary"] = text
        with self.assertRaisesRegex(ValueError, "detailed help"):
            validate_separation(self.model, guide_html(self.model))


if __name__ == "__main__":
    unittest.main()
