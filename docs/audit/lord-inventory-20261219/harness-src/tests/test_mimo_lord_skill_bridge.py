import unittest

from runtime.mimo_lord_skill_bridge import (
    PINNED_LORD_SHA,
    compile_invocation,
    get_role_skills,
    keyword_score,
    recommend_patch_skills,
    resolve_skills,
    select_skills,
)


class LordSkillBridgeTests(unittest.TestCase):
    def test_pinned_lord_skill_functions_are_wired(self):
        role_skills = get_role_skills("patch_engineer")
        self.assertIn("reproduce-before-fix", role_skills)
        self.assertIn("minimal-diff-planner", role_skills)
        task = "Debug the defect, implement the smallest source-only fix, and verify."
        selected = select_skills("patch_engineer", task, max_skills=3)
        self.assertTrue(selected)
        resolved = resolve_skills("patch_engineer", task, max_skills=3)
        self.assertEqual(resolved["mode"], "TASK_JIT")
        self.assertEqual(resolved["skill_ids"], selected)
        compiled = compile_invocation("patch_engineer", task, max_skills=3)
        self.assertEqual(compiled["selected_skill_ids"], selected)
        self.assertGreaterEqual(keyword_score("reproduce-before-fix", "再現と失敗"), 20)
        advisory = recommend_patch_skills(task)
        self.assertTrue(advisory["available"])
        self.assertFalse(advisory["forced_load"])
        self.assertEqual(advisory["pinned"], PINNED_LORD_SHA)
        self.assertEqual(advisory["selected_skill_ids"], selected)


if __name__ == "__main__":
    unittest.main()
