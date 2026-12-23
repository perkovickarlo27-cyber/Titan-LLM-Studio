function finiteNonNegative(value){
  if(value===null||value===undefined||value==='')return null;
  const number=Number(value);
  return Number.isFinite(number)&&number>=0?number:null;
}

export function calculateBenchmarkSample({totalLatencyMs,ttftMs,promptTokens,completionTokens}){
  const total=finiteNonNegative(totalLatencyMs);
  const firstToken=finiteNonNegative(ttftMs);
  const prompt=finiteNonNegative(promptTokens);
  const completion=finiteNonNegative(completionTokens);
  const promptInterval=firstToken;
  const generationInterval=total!==null&&firstToken!==null?total-firstToken:null;
  return {
    totalLatencyMs:total,
    ttftMs:firstToken,
    promptTokens:prompt,
    completionTokens:completion,
    promptTokensPerSecond:prompt!==null&&promptInterval>0?prompt/(promptInterval/1000):null,
    generationTokensPerSecond:completion!==null&&generationInterval>0?completion/(generationInterval/1000):null
  };
}

function percentile(values,ratio){
  const sorted=values.filter(Number.isFinite).sort((a,b)=>a-b);
  if(!sorted.length)return null;
  const index=Math.max(0,Math.ceil(ratio*sorted.length)-1);
  return sorted[index];
}

export function summarizeBenchmarkSamples(samples=[]){
  const values=Array.isArray(samples)?samples:[];
  const median=field=>{
    const sorted=values.map(item=>item?.[field]).filter(Number.isFinite).sort((a,b)=>a-b);
    if(!sorted.length)return null;
    const middle=Math.floor(sorted.length/2);
    return sorted.length%2?sorted[middle]:(sorted[middle-1]+sorted[middle])/2;
  };
  return {
    sampleCount:values.length,
    medianTtftMs:median('ttftMs'),
    medianPromptTokensPerSecond:median('promptTokensPerSecond'),
    medianGenerationTokensPerSecond:median('generationTokensPerSecond'),
    medianTotalLatencyMs:median('totalLatencyMs'),
    p95TotalLatencyMs:percentile(values.map(item=>item?.totalLatencyMs),0.95),
    medianPromptTokens:median('promptTokens'),
    medianCompletionTokens:median('completionTokens')
  };
}
