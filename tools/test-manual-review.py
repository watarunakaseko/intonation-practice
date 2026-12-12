"""Regression tests for PRs that only refresh release metadata or checksums."""
from copy import deepcopy
import json
import unittest

from manual import MODEL, check_review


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

    def test_sync_requires_relevant_chapter(self):
        self.model["review"]["scope"] = "New review"
        self.model["features"][0]["detail"] += " unrelated"
        paths = ["learning/peer-session.mjs"]
        with self.assertRaisesRegex(ValueError, "sync or technology"):
            check_review(self.base, self.model, paths)
        self.model["basicsGuide"]["sync"]["items"][0]["text"] += " updated"
        check_review(self.base, self.model, paths)


if __name__ == "__main__":
    unittest.main()
