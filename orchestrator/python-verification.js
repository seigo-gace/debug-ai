"use strict";
// Existing sandbox action adapter for dependency-free Python unittest projects.
// This detects a bounded, explicit oracle convention, not all Python test runners.
const fs=require("node:fs"),path=require("node:path");
const MAX_TEST_FILES=128;
const TEST_ACTION="python.unittest";
const TEST_LABEL="python3 -I -B -S (stdlib unittest discover tests/test_*.py; nonempty suite)";
const TEST_SCRIPT="import os,sys,unittest; sys.path.insert(0,os.getcwd()); suite=unittest.defaultTestLoader.discover('tests',pattern='test_*.py'); count=suite.countTestCases(); result=unittest.TextTestRunner(verbosity=2).run(suite); print('DEBUGAI_PYTHON_UNITTEST_COMPLETE='+':'.join(map(str,[count,result.testsRun,len(result.skipped),len(result.expectedFailures),len(result.failures),len(result.errors),len(result.unexpectedSuccesses)]))); sys.exit(0 if count==result.testsRun and result.testsRun>0 and not result.skipped and not result.expectedFailures and result.wasSuccessful() else 1)";
const SYNTAX_SCRIPT="import sys, pathlib; p=pathlib.Path(sys.argv[1]); compile(p.read_bytes(),str(p),'exec')";
const DEPENDENCY_NAMES=/^(?:pyproject\.toml|setup\.py|setup\.cfg|Pipfile(?:\.lock)?|poetry\.lock|uv\.lock|pdm\.lock|requirements[^/]*\.txt|environment\.ya?ml|tox\.ini|noxfile\.py|pytest\.ini)$/i;
function discoverPythonChecks(repo){
 const root=fs.realpathSync(repo),names=fs.readdirSync(root,{withFileTypes:true}),dir=names.find(e=>e.name==="tests");
 const dependencyDeclared=names.some(e=>DEPENDENCY_NAMES.test(e.name));
 let detected=dependencyDeclared||names.some(e=>/\.py$/i.test(e.name)&&(e.isFile()||e.isSymbolicLink()));
 const unavailable=(status,required_paths=[])=>({status,detected,required_paths,check:null,execution:"NOT_EXECUTED",coverage:"BOUNDED_ROOT_TESTS_CONVENTION"});
 if(!dir?.isDirectory()||dir.isSymbolicLink())return unavailable("NO_ROOT_TESTS_DIRECTORY");
 const entries=fs.readdirSync(path.join(root,"tests"),{withFileTypes:true});
 detected=detected||entries.some(e=>/\.py$/i.test(e.name));
 const tests=entries.filter(e=>/^test_[A-Za-z0-9_]+\.py$/.test(e.name)&&e.isFile()&&!e.isSymbolicLink()).map(e=>"tests/"+e.name).sort();
 if(!tests.length)return unavailable("NO_ROOT_UNITTEST_CANDIDATES");
 // No implicit pip or dependency installation, no conversion from pytest.
 // Even a declared empty config needs independent runtime admission.
 if(dependencyDeclared)return unavailable("DEPENDENCY_QUALIFICATION_REQUIRED",tests.slice(0,MAX_TEST_FILES));
 if(entries.some(e=>e.isDirectory()||e.isSymbolicLink())||tests.length>MAX_TEST_FILES)return unavailable("TEST_SCOPE_QUALIFICATION_REQUIRED",tests.slice(0,MAX_TEST_FILES));
 return {status:"AVAILABLE_STDLIB_DISCOVERY",detected:true,required_paths:tests,check:{name:"test",configured:true,command:TEST_LABEL},execution:"NOT_EXECUTED",coverage:"BOUNDED_ROOT_TESTS_CONVENTION"};
}
function isPythonOraclePath(relative){
 const base=path.posix.basename(relative);
 return DEPENDENCY_NAMES.test(base)||/^test_.*\.py$/i.test(base)||/^conftest\.py$/i.test(base)||/^sitecustomize\.py$/i.test(base)||/^usercustomize\.py$/i.test(base);
}
function resolvePythonTest(repo,args){
 if(Object.keys(args).length)throw Error("SANDBOX_PYTHON_ACTION_ARGS_INVALID");
 if(discoverPythonChecks(repo).status!=="AVAILABLE_STDLIB_DISCOVERY")throw Error("SANDBOX_PYTHON_TEST_SCOPE_NOT_QUALIFIED");
 return {command:"python3",args:["-I","-B","-S","-c",TEST_SCRIPT],label:TEST_LABEL};
}
function pythonTestReceipt(stdout){
 const rows=String(stdout??"").split(/\r?\n/).filter(line=>line.startsWith("DEBUGAI_PYTHON_UNITTEST_COMPLETE="));
 if(rows.length!==1)return {status:"NOT_VERIFIED",reason:"PYTHON_UNITTEST_COMPLETION_MARKER_MISSING_OR_AMBIGUOUS"};
 const m=/^DEBUGAI_PYTHON_UNITTEST_COMPLETE=(\d+):(\d+):(\d+):(\d+):(\d+):(\d+):(\d+)$/.exec(rows[0]);
 if(!m)return {status:"NOT_VERIFIED",reason:"PYTHON_UNITTEST_COMPLETION_MARKER_INVALID"};
 const [discovered,executed,skipped,expected_failures,failures,errors,unexpected_successes]=m.slice(1).map(Number);
 if(![discovered,executed,skipped,expected_failures,failures,errors,unexpected_successes].every(Number.isSafeInteger)||executed>discovered||skipped+expected_failures+failures+errors+unexpected_successes>executed)
  return {status:"NOT_VERIFIED",reason:"PYTHON_UNITTEST_COUNTS_INVALID"};
 const passed=executed-skipped-expected_failures-failures-errors-unexpected_successes;
 const complete=discovered===executed&&passed>0&&passed===executed&&failures===0&&errors===0&&unexpected_successes===0;
 return {status:complete?"COMPLETED":"FAIL",discovered,executed,skipped,expected_failures,failures,errors,unexpected_successes,passed,reason:complete?null:"PYTHON_UNITTEST_NOT_SUCCESSFULLY_EXECUTED"};
}
module.exports={TEST_ACTION,TEST_LABEL,SYNTAX_SCRIPT,discoverPythonChecks,isPythonOraclePath,resolvePythonTest,pythonTestReceipt};
