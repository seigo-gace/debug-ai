"""Fixture and unavailable-browser guards. No simulated DOM."""
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import unittest
import urllib.request
import urllib.error
import uuid
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location("chat_browser_qualification",ROOT/"scripts/qualify-chat-browser.py")
q=importlib.util.module_from_spec(spec);spec.loader.exec_module(q)
NODE=os.environ.get("DEBUGAI_TEST_PINNED_NODE","node")

class BrowserQualificationBoundaryTests(unittest.TestCase):
    def test_missing_browser_never_starts_fixture_or_claims_dom(self):
        unavailable=q.result("PINNED_CHROMIUM_EXECUTABLE_MISSING")
        with patch.object(q,"browser_preflight",return_value=unavailable),patch.object(q,"Fixture") as fixture:
            result=q.real_browser(NODE,"1"*64)
        fixture.assert_not_called();self.assertFalse(result["browser_executed"])
        self.assertFalse(result["real_dom_verified"]);self.assertIsNone(result["screenshot_sha256"])
        self.assertFalse(result["formal_acceptance_claimed"])
    def test_wrong_binary_hash_never_launch_or_dispatch(self):
        present=q.result("PINNED_BROWSER_BINARY_PRESENT_NOT_LAUNCHED",browser_binary_sha256="1"*64)
        with patch.object(q,"browser_preflight",return_value=present),patch.object(q,"Fixture") as fixture:
            value=q.real_browser(NODE,"2"*64)
        fixture.assert_not_called();self.assertEqual(value["status"],"OWNER_PINNED_BROWSER_SHA_REQUIRED_OR_MISMATCH")
        self.assertFalse(value["real_dom_verified"])
    def test_origin_contract_and_clean_environment(self):
        base="http://127.0.0.1:43210"
        self.assertTrue(q.same_origin(base+"/chat",base));self.assertTrue(q.same_origin(base+"/chat/api/abc",base))
        for url in ("https://127.0.0.1:43210/chat","http://127.0.0.1:43211/chat","http://evil.example/chat",
                    "http://127.0.0.1:43210/not-chat","http://user@127.0.0.1:43210/chat"):
            self.assertFalse(q.same_origin(url,base),url)
        with patch.dict(os.environ,{"AI_CORE_API_KEY":"NO_REAL_KEY","HTTP_PROXY":"http://proxy.invalid",
                                   "DEBUG_AI_TGSERVER_URL":"https://untrusted.invalid"}):
            with q.clean_browser_environment() as env:
                for k in ("AI_CORE_API_KEY","HTTP_PROXY","DEBUG_AI_TGSERVER_URL"):
                    self.assertNotIn(k,env);self.assertNotIn(k,os.environ)
                self.assertTrue(Path(env["HOME"]).is_dir())
            self.assertEqual(os.environ["AI_CORE_API_KEY"],"NO_REAL_KEY")
    def test_actual_authenticated_http_fixture_scope_and_lifecycle(self):
        result=q.fixture_smoke(NODE)
        self.assertEqual(result["status"],"HTTP_FIXTURE_SMOKE_ONLY_BROWSER_NOT_RUN")
        self.assertTrue(result["http_fixture_verified"]);self.assertFalse(result["real_dom_verified"])
        self.assertFalse(result["browser_executed"])
        # Actual HTTP fixture backed by the real handler; no browser/DOM claim.
        with q.Fixture(NODE) as f:
            base=f.base;token=f._token
            opener=urllib.request.build_opener(urllib.request.ProxyHandler({}))
            def submit(payload):
                req=urllib.request.Request(base+"/chat/api",data=json.dumps(payload).encode(),
                    headers={"Authorization":"Bearer "+token,"Content-Type":"application/json"})
                with opener.open(req,timeout=5) as response:return json.load(response)
            ident=str(uuid.uuid4())
            first=submit({"turn_id":ident,"text":"fixture task","max_tokens":512,"mode":"converse","chat_model":"mimo9b"})
            self.assertEqual(first["turns"][0]["state"],"failed")
            self.assertEqual(first["turns"][0]["continuation"]["status"],"CONTINUE")
            resumed=submit({"id":ident,"turn_id":ident,"text":"fixture task","max_tokens":512,
                "mode":"converse","chat_model":"mimo9b","resume":True})
            self.assertEqual(resumed["turns"][0]["answer"],"first part second part")
            self.assertEqual(f.command("report")["calls"],["mimo9b"]*3)
            self.assertEqual(f.command("retire_dasd"),{"action":"retire_dasd","ok":True})
            bad=urllib.request.Request(base+"/chat/api",headers={"Authorization":"Bearer invalid"})
            with self.assertRaises(urllib.error.HTTPError) as error:opener.open(bad,timeout=3)
            self.assertEqual(error.exception.code,401)
            folder=f.folder.name
        self.assertFalse(Path(folder).exists())
        self.assertIsNone(f.process)
