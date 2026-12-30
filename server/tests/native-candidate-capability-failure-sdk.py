"""Pinned SDK reproduction of a failed native load_capability with bounded accounting."""
import pathlib, runpy, tempfile
from pydantic_ai import Agent
from pydantic_ai.messages import ModelResponse, TextPart, ToolCallPart
from pydantic_ai.models.function import FunctionModel
from pydantic_ai.usage import UsageLimits
from pydantic_ai_harness.coder import Coder
from pydantic_ai_harness.skills import Skills

namespace=runpy.run_path("server/control/pydantic-coder-worker.py")
events=[]
namespace["Accounting"].account.__globals__["rpc"]=lambda kind,**payload: events.append((kind,payload))
root=tempfile.mkdtemp()
skill_root=pathlib.Path(root)/".lord-skills"
skill_root.mkdir()
(skill_root/"optional-skill").mkdir()
(skill_root/"optional-skill"/"SKILL.md").write_text("---\nname: optional-skill\ndescription: admitted optional procedure\n---\nUse when relevant.\n")
accounting=namespace["Accounting"]({"optional-skill"},observe_tools=True)
frames=0
tools_seen=[]

def fake_model(messages,info):
    global frames
    frames+=1
    tools_seen.append(sorted(tool.name for tool in info.function_tools))
    if frames==1:
        return ModelResponse(parts=[ToolCallPart(tool_name="load_capability",args={"id":"missing-skill"},tool_call_id="cap-1")])
    return ModelResponse(parts=[TextPart("done")])

agent=Agent(FunctionModel(fake_model),capabilities=[Coder(working_dir=root,repo_context=False,skills=Skills(str(skill_root)),sub_agents=False,caching=False,wrap_up_at_limits=False),accounting])
try:
    agent.run_sync("Load missing-skill and continue.",usage_limits=UsageLimits(request_limit=3))
except Exception as error:
    pass

requests=[payload for kind,payload in events if kind=="account" and payload.get("event",{}).get("kind")=="TOOL_REQUEST"]
outcomes=[payload for kind,payload in events if kind=="tool_outcome"]
assert tools_seen and "load_capability" in tools_seen[0], tools_seen
assert len(requests)==1, events
observations=[payload for kind,payload in events if kind=="tool_request_observation"]
assert len(observations) in (0,1), events
if observations:
    assert observations[0]["requested_capability_id"]=="missing-skill"
    assert len(observations[0]["argument_sha256"])==64
    assert observations[0]["event_id"].startswith("sdk-3-tool-load_capability-")
assert len(outcomes)==0, events
print("PINNED_SDK_CAPABILITY_FAILURE_UNCONFIRMED_NO_RETURN")
