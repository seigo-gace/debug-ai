"""Actual pinned OpenAI SDK parsed terminal usage, no model call."""
import importlib.util
from pathlib import Path
import unittest
from openai.types.chat import ChatCompletionChunk

spec = importlib.util.spec_from_file_location("native_worker", Path(__file__).resolve().parents[1] / "control/pydantic-coder-worker.py")
worker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(worker)

class NativeSdkReasoningAliasTests(unittest.TestCase):
    def test_sdk_parsed_alias_projection(self):
        cases = [
            ({"completion_tokens_details": {"reasoning_tokens": 8}}, 8),
            ({"thinking_tokens": 8}, 8),
            ({"thinking_tokens": 8, "completion_tokens_details": {"reasoning_tokens": 8}}, 8),
            ({"thinking_tokens": 7, "completion_tokens_details": {"reasoning_tokens": 8}}, None),
            ({"thinking_tokens": "8", "completion_tokens_details": {"reasoning_tokens": 8}}, None),
            ({"thinking_tokens": 21, "completion_tokens_details": {"reasoning_tokens": 21}}, None),
            ({}, "ABSENT"),
        ]
        for extra, expected in cases:
            with self.subTest(extra=extra):
                usage = {"prompt_tokens": 800, "completion_tokens": 20, "total_tokens": 820, **extra}
                chunk = ChatCompletionChunk.model_validate({"id": "fixture", "object": "chat.completion.chunk", "created": 0, "model": "fixture", "choices": [], "usage": usage})
                # The SDK extra legacy field is visible to the actual worker.
                if "thinking_tokens" in extra:
                    self.assertEqual(chunk.usage.model_dump(exclude_unset=True)["thinking_tokens"], extra["thinking_tokens"])
                projected = worker._metric_event(chunk)["usage"]
                self.assertEqual(projected.get("thinking_tokens", "ABSENT"), expected)
                self.assertTrue(set(projected) <= {"prompt_tokens", "completion_tokens", "total_tokens", "thinking_tokens"})

if __name__ == "__main__":
    unittest.main()
