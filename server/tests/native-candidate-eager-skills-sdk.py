"""Pinned SDK proof that phase-critical capabilities are eager while optional Skills stay deferred."""
import json, pathlib, runpy, tempfile
from pydantic_ai import Agent
from pydantic_ai.capabilities import Capability
from pydantic_ai.messages import ModelResponse, TextPart, ToolCallPart
from pydantic_ai.models.function import FunctionModel
from pydantic_ai.usage import UsageLimits
from pydantic_ai_harness.coder import Coder
from pydantic_ai_harness.skills import Skills

worker=runpy.run_path("server/control/pydantic-coder-worker.py")
instructions=worker["candidate_instructions"]
root=tempfile.mkdtemp()
skill_root=pathlib.Path(root)/".lord-skills"/"demo-skill"
skill_root.mkdir(parents=True)
(skill_root/"SKILL.md").write_text("---\nname: demo-skill\ndescription: admitted demo procedure\n---\nOptional deferred procedure.\n")
(pathlib.Path(root)/"target.txt").write_text("before\n")
frames=[]

def fake_model(messages,info):
    frames.append({"tools":sorted(tool.name for tool in info.function_tools),"instructions":info.instructions or ""})
    if len(frames)==1:
        assert "load_capability" not in frames[-1]["tools"]
        assert "Use the eager phase procedure." in frames[-1]["instructions"]
        return ModelResponse(parts=[ToolCallPart(tool_name="edit_file",args={"path":"target.txt","old_text":"before\n","new_text":"after\n"},tool_call_id="edit-1")])
    return ModelResponse(parts=[TextPart("done")])

agent=Agent(
    FunctionModel(fake_model),
    instructions=instructions(["demo-skill"],["demo-skill"])+" OWNER_EAGER_NATIVE_CAPABILITY_IDS=[\"demo-skill\"].",
    capabilities=[
        Coder(working_dir=root,repo_context=False,skills=False,sub_agents=False,caching=False,wrap_up_at_limits=False),
        Capability(id="demo-skill",instructions="Use the eager phase procedure.",defer_loading=False),
    ],
)
agent.run_sync("Use the eager phase procedure and edit target.txt.",usage_limits=UsageLimits(request_limit=4))
assert (pathlib.Path(root)/"target.txt").read_text()=="after\n"
assert len(frames)==2
print("PINNED_SDK_EAGER_SKILL_AND_EDIT_PASS")
print("SDK_EAGER_FRAME_TOOLS",json.dumps([frame["tools"] for frame in frames]))
