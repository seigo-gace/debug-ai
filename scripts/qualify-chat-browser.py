#!/usr/bin/env python3
"""Explicit local browser UI qualification, never a production browser owner.

Uses whole existing Playwright Chromium API. Only the exact local deterministic
chat fixture and its disposable auth/session are allowed. A missing browser
fails closed; no download, simulated browser, arbitrary target, or real model.
"""
import argparse
from contextlib import contextmanager
import hashlib
import importlib.metadata
import json
import os
import platform
from pathlib import Path
import re
import select
import shutil
import subprocess
import tempfile
import urllib.error
import urllib.request
from urllib.parse import urlsplit

SCHEMA="debugai.chat-real-browser-qualification/v1"
PLAYWRIGHT_VERSION="1.62.0"
CHROMIUM_VERSION="151.0.7922.34"
CHROMIUM_REVISION="1234"
NODE_VERSION="v24.20.0"
MODELS=("deepseek4b","qwen38","mimo9b","dasd4b")
HEX=re.compile(r"^[0-9a-f]{64}$")
ROOT=Path(__file__).resolve().parents[1]


def result(status, **kw):
    return {"schema":SCHEMA,"status":status,"browser_executed":False,"real_dom_verified":False,
            "model_response_kind":"DETERMINISTIC_FIXTURE_ONLY","formal_acceptance_claimed":False,
            "screenshot_sha256":None,**kw}


def sha256_file(path):
    h=hashlib.sha256()
    with Path(path).open("rb") as f:
        while chunk:=f.read(1024*1024):h.update(chunk)
    return h.hexdigest()


def selected_browser_cache():
    configured=os.environ.get("PLAYWRIGHT_BROWSERS_PATH")
    if configured=="0":return "0"
    if configured:return str(Path(configured).resolve())
    return str(Path(os.environ.get("XDG_CACHE_HOME") or Path.home()/".cache")/"ms-playwright")


def managed_binary_precheck():
    # Availability only: use the pinned package registry's normal Linux
    # executable layout to avoid starting its driver when the binary is absent.
    # An existing binary is still confirmed by the public Playwright API.
    import playwright
    package=Path(playwright.__file__).parent/"driver"/"package"
    values=json.loads((package/"browsers.json").read_text())["browsers"]
    entry=next(v for v in values if v["name"]=="chromium")
    if entry.get("revision")!=CHROMIUM_REVISION or entry.get("browserVersion")!=CHROMIUM_VERSION:
        raise RuntimeError("PLAYWRIGHT_REGISTRY_PIN_MISMATCH")
    machine=platform.machine().lower()
    if platform.system()!="Linux" or machine not in ("x86_64","amd64","aarch64","arm64"):
        raise RuntimeError("BROWSER_FIXTURE_PLATFORM_UNQUALIFIED")
    cache=selected_browser_cache()
    root=package/".local-browsers" if cache=="0" else Path(cache)
    sub="chrome-linux64" if machine in ("x86_64","amd64") else "chrome-linux"
    return root/("chromium-"+CHROMIUM_REVISION)/sub/"chrome"


@contextmanager
def clean_browser_environment():
    # The Playwright driver also inherits the process environment, not just
    # Chromium's child env. Preserve only local runtime/cache selection and
    # a fresh temporary home; no existing auth, proxy or API credentials.
    old=dict(os.environ)
    cache=selected_browser_cache()
    with tempfile.TemporaryDirectory(prefix="lord-browser-owner-") as directory:
        allowed=fixture_environment()
        allowed.update(HOME=directory,TMPDIR=directory,PLAYWRIGHT_BROWSERS_PATH=cache,
                       PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD="1")
        os.environ.clear();os.environ.update(allowed)
        try:yield allowed
        finally:os.environ.clear();os.environ.update(old)


def browser_preflight():
    try:version=importlib.metadata.version("playwright")
    except importlib.metadata.PackageNotFoundError:return result("PLAYWRIGHT_NOT_INSTALLED")
    if version!=PLAYWRIGHT_VERSION:return result("PLAYWRIGHT_VERSION_MISMATCH",observed_playwright_version=version)
    try:
        expected=managed_binary_precheck()
        if not expected.is_file() or not os.access(expected,os.X_OK):
            return result("PINNED_CHROMIUM_EXECUTABLE_MISSING",playwright_version=version,
                          expected_chromium_version=CHROMIUM_VERSION,expected_revision=CHROMIUM_REVISION)
        from playwright.sync_api import sync_playwright
        with clean_browser_environment(),sync_playwright() as pw:
            path=Path(pw.chromium.executable_path)
            if path.resolve()!=expected.resolve() or not path.is_file() or not os.access(path,os.X_OK):
                return result("PLAYWRIGHT_EXECUTABLE_PATH_MISMATCH",playwright_version=version)
            return result("PINNED_BROWSER_BINARY_PRESENT_NOT_LAUNCHED",playwright_version=version,
                          expected_chromium_version=CHROMIUM_VERSION,expected_revision=CHROMIUM_REVISION,
                          browser_binary_sha256=sha256_file(path))
    except Exception:
        return result("PLAYWRIGHT_DRIVER_OR_BINARY_UNAVAILABLE",playwright_version=version)


def fixture_environment():
    # Never inherit actual API keys, auth, TGserver, tools or workspace mounts.
    return {k:v for k,v in os.environ.items() if k in ("PATH","LANG","LC_ALL","TZ")}


class Fixture:
    def __init__(self, node):
        self.node=node;self.process=None;self.folder=None;self.base=None;self._token=None
    def _read(self):
        assert self.process and self.process.stdout
        ready,_,_=select.select([self.process.stdout],[],[],10)
        if not ready:raise RuntimeError("FIXTURE_IPC_TIMEOUT")
        line=self.process.stdout.readline(8193)
        if not line or len(line)>8192:raise RuntimeError("FIXTURE_IPC_INVALID")
        obj=json.loads(line)
        if not isinstance(obj,dict):raise RuntimeError("FIXTURE_IPC_INVALID")
        return obj
    def command(self, action):
        assert self.process and self.process.stdin
        self.process.stdin.write(json.dumps({"action":action})+"\n");self.process.stdin.flush()
        return self._read()
    def __enter__(self):
        version=subprocess.run([self.node,"--version"],capture_output=True,text=True,
                               env=fixture_environment(),timeout=5,check=True).stdout.strip()
        if version!=NODE_VERSION:raise RuntimeError("PINNED_NODE_VERSION_REQUIRED")
        self.folder=tempfile.TemporaryDirectory(prefix="lord-real-browser-fixture-")
        try:
            self.process=subprocess.Popen([self.node,str(ROOT/"scripts/chat-browser-fixture.cjs"),self.folder.name],
                stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True,
                cwd=ROOT,env=fixture_environment())
            value=self._read()
            if type(value.get("port")) is not int or not 1<=value["port"]<=65535 or not isinstance(value.get("token"),str) or not re.fullmatch(r"[0-9a-f]{48}",value["token"]):
                raise RuntimeError("FIXTURE_BOOTSTRAP_INVALID")
            self.base=f"http://127.0.0.1:{value['port']}";self._token=value["token"];return self
        except BaseException:
            self.close();raise
    def close(self):
        if self.process is not None:
            try:
                if self.process.poll() is None and self.process.stdin:
                    self.process.stdin.write('{"action":"close"}\n');self.process.stdin.flush()
                self.process.wait(timeout=5)
            except (OSError,subprocess.TimeoutExpired):
                if self.process.poll() is None:self.process.terminate()
                try:self.process.wait(timeout=2)
                except subprocess.TimeoutExpired:self.process.kill();self.process.wait(timeout=2)
            finally:
                for stream in (self.process.stdin,self.process.stdout):
                    if stream:stream.close()
                self.process=None
        if self.folder:self.folder.cleanup();self.folder=None
        self._token=None
    def __exit__(self,*_):self.close()


def fixture_smoke(node):
    # Explicitly HTTP-only. Neither this nor old vm-DOM tests qualify browser.
    with Fixture(node) as f:
        opener=urllib.request.build_opener(urllib.request.ProxyHandler({}))
        try:
            with opener.open(f.base+"/chat/api",timeout=3):raise RuntimeError("UNAUTHENTICATED_FIXTURE_OPEN")
        except urllib.error.HTTPError as e:
            if e.code!=401:raise
        req=urllib.request.Request(f.base+"/chat/api",headers={"Authorization":"Bearer "+f._token})
        with opener.open(req,timeout=3) as reply:
            data=json.load(reply)
        if data.get("chat_models")!=list(MODELS):raise RuntimeError("FIXTURE_MODEL_CATALOGUE_INVALID")
        if f.command("report").get("calls")!=[]:raise RuntimeError("FIXTURE_MODEL_DISPATCH_UNEXPECTED")
    return result("HTTP_FIXTURE_SMOKE_ONLY_BROWSER_NOT_RUN",http_fixture_verified=True)


def same_origin(url, base):
    parsed=urlsplit(url);expected=urlsplit(base)
    if parsed.scheme!="http" or parsed.netloc!=expected.netloc or parsed.username is not None:return False
    return parsed.path in ("/chat","/chat/ui.js","/chat/ui.css","/chat/api","/favicon.ico") or parsed.path.startswith("/chat/api/")


def real_browser(node, expected_binary_sha, artifact_dir=None):
    pre=browser_preflight()
    if pre["status"]!="PINNED_BROWSER_BINARY_PRESENT_NOT_LAUNCHED":return pre
    if not isinstance(expected_binary_sha,str) or not HEX.fullmatch(expected_binary_sha) or pre["browser_binary_sha256"]!=expected_binary_sha:
        return {**pre,"status":"OWNER_PINNED_BROWSER_SHA_REQUIRED_OR_MISMATCH"}
    if artifact_dir is None:return {**pre,"status":"LOCAL_ARTIFACT_DIRECTORY_REQUIRED"}
    artifacts=Path(artifact_dir).absolute()
    if artifacts.exists() or not artifacts.parent.is_dir():return {**pre,"status":"NEW_LOCAL_ARTIFACT_DIRECTORY_REQUIRED"}
    from playwright.sync_api import sync_playwright,expect
    progress="BROWSER_LAUNCH";started=False;checks=[];screenshot=None
    try:
        with clean_browser_environment() as env,sync_playwright() as pw:
            path=Path(pw.chromium.executable_path)
            if sha256_file(path)!=expected_binary_sha:return {**pre,"status":"BROWSER_BINARY_CHANGED"}
            # Require Chromium's sandbox on. Do not weaken isolation or retry
            # with --no-sandbox. Existing ordinary sidecar socket-deny is not
            # changed; owner must use the separately approved disposable image.
            browser=pw.chromium.launch(headless=True,executable_path=str(path),chromium_sandbox=True,timeout=15000,env=env)
            started=True
            try:
                if browser.version!=CHROMIUM_VERSION:raise RuntimeError("BROWSER_VERSION_MISMATCH")
                with Fixture(node) as f:
                    context=browser.new_context(viewport={"width":1440,"height":900},service_workers="block")
                    try:
                        page=context.new_page();page.set_default_timeout(10000)
                        blocked=[];posts=[];errors=[]
                        def fence(route):
                            if same_origin(route.request.url,f.base):route.continue_()
                            else:blocked.append(True);route.abort()
                        context.route("**/*",fence)
                        page.on("pageerror",lambda _:errors.append(True))
                        def capture(req):
                            if req.method=="POST" and req.url==f.base+"/chat/api":
                                payload=req.post_data_json
                                if not isinstance(payload,dict):raise RuntimeError("BROWSER_POST_BINDING_INVALID")
                                posts.append(payload)
                        page.on("request",capture)
                        page.on("dialog",lambda dialog:dialog.accept(f._token) if dialog.type=="prompt" else dialog.dismiss())
                        progress="AUTH_REQUIRED"
                        with page.expect_response(lambda r:r.url==f.base+"/chat/api" and r.status==401):
                            page.goto(f.base+"/chat",wait_until="load")
                        expect(page.locator("#connection")).to_have_text("未接続")
                        page.locator("#login").click()
                        expect(page.locator("#connection")).to_have_text("接続済み")
                        checks.append("ACTUAL_BROWSER_AUTH_REQUIRED_AND_LOGIN")
                        # Actual UI clicks/fill/select and real authenticated
                        # POSTs. No evaluate() injection or simulated DOM nodes.
                        for model in MODELS:
                            progress="TURN_RESUME_EDIT_"+model
                            page.locator("#new").click()
                            page.locator("#mode").select_option(model)
                            page.locator("#budget").select_option("512")
                            user="Original "+model;page.locator("#prompt").fill(user)
                            page.locator("#send").click()
                            expect(page.get_by_role("button",name="回答を再開",exact=True)).to_be_visible()
                            expect(page.locator("#send")).to_be_enabled()
                            first=posts[-1];turn=first.get("turn_id")
                            if not isinstance(turn,str) or first.get("chat_model")!=model or first.get("text")!=user:raise RuntimeError("FIRST_POST_BINDING_INVALID")
                            expect(page.locator(".native-response .answer").last).to_have_text("first part ",use_inner_text=False)
                            page.locator("#mode").select_option(next(x for x in MODELS if x!=model))
                            page.get_by_role("button",name="回答を再開",exact=True).click()
                            expect(page.locator(".native-response .answer").last).to_have_text("first part second part")
                            expect(page.locator("#send")).to_be_enabled()
                            if posts[-1]!={"id":turn,"turn_id":turn,"text":user,"max_tokens":512,"mode":"converse","chat_model":model,"resume":True}:raise RuntimeError("RESUME_POST_BINDING_INVALID")
                            page.get_by_role("button",name="編集して再送",exact=True).first.click()
                            expect(page.locator("#mode")).to_have_value(model)
                            expect(page.locator("#prompt")).to_have_value(user)
                            expect(page.locator("#budget")).to_have_value("512")
                            page.locator("#prompt").fill(user+" edited")
                            page.locator("#send").click()
                            expect(page.locator(".native-turn")).to_have_count(2)
                            expect(page.locator(".native-response .answer").last).to_have_text("edited reply")
                            expect(page.locator("#send")).to_be_enabled()
                            edit=posts[-1]
                            if edit.get("id")!=turn or edit.get("turn_id")==turn or edit.get("chat_model")!=model or edit.get("text")!=user+" edited":raise RuntimeError("EDIT_POST_BINDING_INVALID")
                            checks.append("MODEL_BOUND_RESUME_AND_EDIT_"+model)
                        expected=list(m for model in MODELS for m in (model,)*4)
                        if f.command("report").get("calls")!=expected:raise RuntimeError("FIXTURE_CALL_BINDING_INVALID")
                        progress="RETIRED_MODEL_DENIAL"
                        if f.command("reset_dasd").get("ok") is not True:raise RuntimeError("FIXTURE_RESET_FAILED")
                        page.locator("#new").click();page.locator("#mode").select_option("dasd4b");page.locator("#prompt").fill("Retired fixture model");page.locator("#send").click()
                        expect(page.get_by_role("button",name="回答を再開",exact=True)).to_be_visible();expect(page.locator("#send")).to_be_enabled()
                        if f.command("retire_dasd").get("ok") is not True:raise RuntimeError("FIXTURE_RETIRE_FAILED")
                        # Actual login refresh of the same session, no direct
                        # JS state manipulation, and no silent fallback.
                        page.locator("#login").click()
                        expect(page.locator('#mode option[value="dasd4b"]')).to_have_count(0)
                        before=len(posts)
                        page.get_by_role("button",name="回答を再開",exact=True).click()
                        expect(page.locator("#notice")).to_contain_text("現在利用できません")
                        page.get_by_role("button",name="編集して再送",exact=True).click()
                        expect(page.locator("#notice")).to_contain_text("自動で別モデルへ変更しません")
                        if len(posts)!=before or f.command("report").get("calls")!=expected+["dasd4b","dasd4b"]:raise RuntimeError("RETIRED_MODEL_DISPATCHED")
                        checks.append("RETIRED_MODEL_NO_SILENT_FALLBACK")
                        progress="DOM_AND_SCREENSHOT"
                        box=page.locator("#form").bounding_box()
                        if not box or box["width"]<=0 or box["height"]<=0 or page.title()!="Lord":raise RuntimeError("DOM_NOT_RENDERED")
                        raw=page.screenshot(type="png")
                        if not raw.startswith(b"\x89PNG\r\n\x1a\n") or len(raw)<100:raise RuntimeError("BROWSER_SCREENSHOT_INVALID")
                        if blocked or errors:raise RuntimeError("BROWSER_FENCE_OR_PAGE_ERROR")
                        screenshot=hashlib.sha256(raw).hexdigest()
                        artifacts.mkdir(mode=0o700,parents=False,exist_ok=False)
                        with (artifacts/"chat-fixture.png").open("xb") as file:file.write(raw)
                        if sha256_file(artifacts/"chat-fixture.png")!=screenshot:raise RuntimeError("BROWSER_SCREENSHOT_READBACK_MISMATCH")
                        checks.append("REAL_DOM_LAYOUT_AND_PNG_CAPTURE")
                    finally:context.close()
            finally:browser.close()
    except Exception:
        # Do not print exception bodies, request payloads, ephemeral token,
        # screenshots or storage contents. Phase identifies exact failed step.
        return {**pre,"status":"REAL_BROWSER_FIXTURE_FAIL","browser_executed":started,"failed_phase":progress,"completed_checks":checks}
    return {**pre,"status":"REAL_BROWSER_FIXTURE_PASS_NOT_FORMAL_ACCEPTANCE","browser_executed":True,
            "real_dom_verified":True,"completed_checks":checks,"viewport":{"width":1440,"height":900},
            "chromium_version":CHROMIUM_VERSION,"screenshot_sha256":screenshot,"screenshot_filename":"chat-fixture.png",
            "physical_model_inference":False,"os_desktop_input_verified":False}


def main():
    p=argparse.ArgumentParser(description=__doc__)
    mode=p.add_mutually_exclusive_group(required=True);mode.add_argument("--probe",action="store_true");mode.add_argument("--http-fixture-smoke",action="store_true");mode.add_argument("--run-real-browser",action="store_true")
    p.add_argument("--node",default="node");p.add_argument("--expected-browser-sha256");p.add_argument("--artifact-dir")
    args=p.parse_args()
    try:
        value=browser_preflight() if args.probe else fixture_smoke(args.node) if args.http_fixture_smoke else real_browser(args.node,args.expected_browser_sha256,args.artifact_dir)
    except (OSError,ValueError,RuntimeError,subprocess.SubprocessError):
        value=result("FIXTURE_OR_PREFLIGHT_FAIL")
    print(json.dumps(value,sort_keys=True,ensure_ascii=False),flush=True)
    return 0 if value["status"] in ("REAL_BROWSER_FIXTURE_PASS_NOT_FORMAL_ACCEPTANCE","HTTP_FIXTURE_SMOKE_ONLY_BROWSER_NOT_RUN","PINNED_BROWSER_BINARY_PRESENT_NOT_LAUNCHED") else 3


if __name__=="__main__":raise SystemExit(main())
