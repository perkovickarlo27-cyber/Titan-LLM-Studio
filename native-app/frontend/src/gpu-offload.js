import { estimateModelMemory } from './model-library.js';

const DEDICATED_RESERVE_RATIO = 0.20;
const SHARED_RESERVE_RATIO = 0.35;

function finitePositive(value){
  const number=Number(value);
  return Number.isFinite(number)&&number>0?number:null;
}

function gpuMemoryBudget(device,availableMemoryBytes){
  const dedicated=finitePositive(device?.dedicatedMemoryBytes);
  if(dedicated!==null){
    return {
      capacityBytes:dedicated,
      usableBytes:Math.floor(dedicated*(1-DEDICATED_RESERVE_RATIO)),
      memoryType:'dedicated VRAM',
      reserveRatio:DEDICATED_RESERVE_RATIO
    };
  }
  const shared=finitePositive(device?.sharedMemoryBytes);
  const available=finitePositive(availableMemoryBytes);
  if(shared!==null&&available!==null){
    const capacityBytes=Math.min(shared,available);
    return {
      capacityBytes,
      usableBytes:Math.floor(capacityBytes*(1-SHARED_RESERVE_RATIO)),
      memoryType:'shared system memory',
      reserveRatio:SHARED_RESERVE_RATIO
    };
  }
  return null;
}

function cpuDecision(reason,extra={}){
  return {mode:'cpu',gpuLayers:0,reason,message:reason,...extra};
}

/**
 * Full GPU offload is attempted only when a coarse model-size/context heuristic fits
 * within a reported device-memory budget after a reserve. This is not architecture-aware,
 * does not read live free VRAM and is not a guarantee against allocation failure. Partial
 * layer counts are not guessed because Titan does not yet parse GGUF layer metadata.
 */
export function chooseGpuOffload({
  choice='auto',
  modelBytes=null,
  contextTokens=4096,
  gpuDevices=[],
  availableMemoryBytes=null
}={}){
  if(choice==='cpu')return cpuDecision('CPU-only inference is selected. GPU offload is disabled.');

  const estimate=estimateModelMemory(modelBytes,contextTokens);
  const candidates=(Array.isArray(gpuDevices)?gpuDevices:[])
    .filter(device=>device?.inferenceSupported===true)
    .map(device=>{
      const budget=gpuMemoryBudget(device,availableMemoryBytes);
      return budget?{device,...budget}:null;
    })
    .filter(Boolean)
    .sort((left,right)=>right.usableBytes-left.usableBytes);

  const explicit=choice==='gpu';
  if(estimate.totalBytes===null){
    const message='GPU offload was not attempted because the selected model size is unknown. Auto will use CPU until a reliable memory estimate is available.';
    return explicit?{mode:'unavailable',gpuLayers:0,error:message,message}:cpuDecision(message);
  }
  if(!candidates.length){
    const message='No compatible GPU with a reported memory budget is available. Auto will use CPU inference.';
    return explicit?{mode:'unavailable',gpuLayers:0,error:message,message}:cpuDecision(message);
  }

  const best=candidates[0];
  const estimateBytes=estimate.totalBytes;
  const fits=estimateBytes<=best.usableBytes;
  const reserveBytes=best.capacityBytes-best.usableBytes;
  const deviceName=String(best.device.name||'Supported GPU');
  const capacityMessage=`${deviceName}: ${best.memoryType} ${best.capacityBytes} bytes, ${best.usableBytes} bytes usable after a ${Math.round(best.reserveRatio*100)}% safety reserve.`;
  if(!fits){
    const message=`Heuristic model working-set estimate ${estimateBytes} bytes exceeds the GPU budget estimate of ${best.usableBytes} bytes. ${capacityMessage} Auto will use CPU; choose a smaller model or shorter context for GPU inference.`;
    return explicit
      ?{mode:'unavailable',gpuLayers:0,error:message,message,estimatedBytes:estimateBytes,usableBytes:best.usableBytes,deviceName}
      :cpuDecision(message,{estimatedBytes:estimateBytes,usableBytes:best.usableBytes,deviceName});
  }

  const message=`Heuristic preflight estimate suggests full GPU offload may fit on ${deviceName}: ${estimateBytes} bytes estimated, ${best.usableBytes} bytes after reserve. This is not architecture-aware or a live free-VRAM reading; runtime allocation can still fail and use the CPU fallback.`;
  return {
    mode:'gpu',
    gpuLayers:999,
    reason:message,
    message,
    deviceName,
    memoryType:best.memoryType,
    estimatedBytes:estimateBytes,
    capacityBytes:best.capacityBytes,
    usableBytes:best.usableBytes,
    reserveBytes
  };
}

export function isGpuRuntimeStartupError(error){
  const message=String(error?.message??error??'');
  const mentionsGpuBackend=/(?:Vulkan|Metal|GPU backend|GPU runtime)/i.test(message);
  const indicatesStartupFailure=/(?:runtime|backend|driver|device|memory|allocat|initiali|health|ready|start|enumerat|supported)/i.test(message);
  return mentionsGpuBackend&&indicatesStartupFailure;
}
