"use strict";
// Existing sandbox action adapter for dependency-free Python unittest projects.
// This detects a bounded, explicit oracle convention, not all Python test runners.
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const MAX_TEST_FILES=128;
const TEST_ACTION="python.unittest";
const TEST_LABEL="python3 -I -B -S (stdlib unittest discover each admitted tests/test_*.py; nonempty suites)";
// Explicit admitted source filenames come from discovery, not caller/model
// arguments. Run each named file's suite in the same isolated interpreter,
// verifying nonempty and complete execution separately; an unrelated passing
// module cannot cover a zero-test file or a suppressing load_tests hook.
const TEST_SCRIPT=`import os,sys,unittest,hashlib,json
sys.path.insert(0,os.getcwd())
files=sys.argv[1:]
totals=[0]*7
successful=0
rows=[]
for rel in files:
    suite=unittest.TestLoader().discover('tests',pattern=os.path.basename(rel))
    count=suite.countTestCases()
    result=unittest.TextTestRunner(verbosity=2).run(suite)
    values=[count,result.testsRun,len(result.skipped),len(result.expectedFailures),len(result.failures),len(result.errors),len(result.unexpectedSuccesses)]
    totals=[a+b for a,b in zip(totals,values)]
    rows.append(values)
    successful+=int(count==result.testsRun and result.testsRun>0 and not result.skipped and not result.expectedFailures and result.wasSuccessful())
digest=hashlib.sha256(json.dumps(files,separators=(',',':')).encode()).hexdigest()
print('DEBUGAI_PYTHON_UNITTEST_FILES='+digest+':'+(';'.join(','.join(map(str,row)) for row in rows)))
print('DEBUGAI_PYTHON_UNITTEST_COMPLETE='+':'.join(map(str,totals)))
sys.exit(0 if files and successful==len(files) else 1)`;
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
 const discovery=discoverPythonChecks(repo);
 if(discovery.status!=="AVAILABLE_STDLIB_DISCOVERY")throw Error("SANDBOX_PYTHON_TEST_SCOPE_NOT_QUALIFIED");
 return {command:"python3",args:["-I","-B","-S","-c",TEST_SCRIPT,...discovery.required_paths],label:TEST_LABEL,required_paths:discovery.required_paths};
}
function pythonTestReceipt(stdout,expectedPaths){
 const unavailable=reason=>({status:"NOT_VERIFIED",reason});
 if(!Array.isArray(expectedPaths)||!expectedPaths.length||expectedPaths.length>MAX_TEST_FILES||new Set(expectedPaths).size!==expectedPaths.length||expectedPaths.some(p=>typeof p!=="string"||!/^tests\/test_[A-Za-z0-9_]+\.py$/.test(p)))return unavailable("PYTHON_UNITTEST_FILE_SCOPE_INVALID");
 const fileRows=String(stdout??"").split(/\r?\n/).filter(line=>line.startsWith("DEBUGAI_PYTHON_UNITTEST_FILES="));
 const fm=fileRows.length===1?/^DEBUGAI_PYTHON_UNITTEST_FILES=([a-f0-9]{64}):([0-9,;]+)$/.exec(fileRows[0]):null;
 if(!fm)return unavailable("PYTHON_UNITTEST_FILE_COVERAGE_MISSING_OR_AMBIGUOUS");
 const expectedHash=crypto.createHash("sha256").update(JSON.stringify(expectedPaths)).digest("hex");
 const encodedRows=fm[2].split(";");
 if(fm[1]!==expectedHash||encodedRows.length!==expectedPaths.length||encodedRows.some(row=>!/^\d+(?:,\d+){6}$/.test(row)))return unavailable("PYTHON_UNITTEST_FILE_COVERAGE_INVALID");
 const fields=["discovered","executed","skipped","expected_failures","failures","errors","unexpected_successes"];
 function validCounts(v){return v.every(Number.isSafeInteger)&&v[1]<=v[0]&&v.slice(2).reduce((a,b)=>a+b,0)<=v[1];}
 const countsByFile=encodedRows.map(row=>row.split(",").map(Number));
 if(countsByFile.some(v=>!validCounts(v)))return unavailable("PYTHON_UNITTEST_FILE_COVERAGE_INVALID");
 const fileTotals=fields.map((_,i)=>countsByFile.reduce((sum,v)=>sum+v[i],0));
 const files=countsByFile.map((v,i)=>{
  const passed=v[1]-v.slice(2).reduce((a,b)=>a+b,0);
  return {path:expectedPaths[i],...Object.fromEntries(fields.map((k,j)=>[k,v[j]])),passed,status:v[0]===v[1]&&passed===v[1]&&passed>0?"COMPLETED":"FAIL"};
 });
 const declared=files.length,nonempty=files.filter(f=>f.discovered>0).length,fully_executed=files.filter(f=>f.discovered===f.executed&&f.executed>0).length,successfully_executed=files.filter(f=>f.status==="COMPLETED").length;
 const file_coverage={declared,nonempty,fully_executed,successfully_executed,paths_sha256:expectedHash,files};
 const rows=String(stdout??"").split(/\r?\n/).filter(line=>line.startsWith("DEBUGAI_PYTHON_UNITTEST_COMPLETE="));
 if(rows.length!==1)return {status:"NOT_VERIFIED",reason:"PYTHON_UNITTEST_COMPLETION_MARKER_MISSING_OR_AMBIGUOUS"};
 const m=/^DEBUGAI_PYTHON_UNITTEST_COMPLETE=(\d+):(\d+):(\d+):(\d+):(\d+):(\d+):(\d+)$/.exec(rows[0]);
 if(!m)return {status:"NOT_VERIFIED",reason:"PYTHON_UNITTEST_COMPLETION_MARKER_INVALID"};
 const [discovered,executed,skipped,expected_failures,failures,errors,unexpected_successes]=m.slice(1).map(Number);
 if(!validCounts([discovered,executed,skipped,expected_failures,failures,errors,unexpected_successes]))
  return {status:"NOT_VERIFIED",reason:"PYTHON_UNITTEST_COUNTS_INVALID"};
 const passed=executed-skipped-expected_failures-failures-errors-unexpected_successes;
 if(![discovered,executed,skipped,expected_failures,failures,errors,unexpected_successes].every((n,i)=>n===fileTotals[i]))return unavailable("PYTHON_UNITTEST_FILE_COVERAGE_COUNT_MISMATCH");
 const complete=discovered===executed&&passed>0&&passed===executed&&failures===0&&errors===0&&unexpected_successes===0&&successfully_executed===declared;
 return {status:complete?"COMPLETED":"FAIL",discovered,executed,skipped,expected_failures,failures,errors,unexpected_successes,passed,file_coverage,reason:complete?null:"PYTHON_UNITTEST_NOT_SUCCESSFULLY_EXECUTED"};
}
module.exports={TEST_ACTION,TEST_LABEL,SYNTAX_SCRIPT,discoverPythonChecks,isPythonOraclePath,resolvePythonTest,pythonTestReceipt};
