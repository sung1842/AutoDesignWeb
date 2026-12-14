export const PACKAGE_NAME = "@tastefit/llm";
export {
  LLM_MODES,
  LLM_ROLES,
  LlmError,
  createGateway,
  normalizeJson,
  parseMode,
  promptVersionId,
  requestHash,
  type Gateway,
  type LlmErrorCode,
  type LlmMode,
  type LlmRequest,
  type LlmResponse,
  type LlmRole,
} from "./gateway.js";
export { assemblePrompt, type AssembledPrompt, type PromptInput } from "./prompt.js";
export {
  PromptMetaSchema,
  computePromptsLock,
  diffPromptsLock,
  escapeData,
  loadPrompt,
  parsePromptFile,
  readPromptsLock,
  renderPrompt,
  templateVars,
  type LockProblem,
  type PromptFile,
  type PromptMeta,
  type PromptsLock,
} from "./prompt-file.js";
export {
  ModelsSchema,
  UnapprovedProcessorError,
  assertLiveReady,
  checkModelsCompliance,
  defaultModelsPath,
  loadModels,
  loadProcessors,
  processorProblem,
  type ModelEntry,
  type Models,
} from "./models.js";
export {
  MOCK_SCENARIOS,
  parseScenario,
  scenarioApplies,
  type MockScenarioName,
  type Scenario,
  type ScenarioScope,
} from "./scenario.js";
export {
  createMockProvider,
  mockSeed,
  MOCK_SPEC,
  type CacheState,
  type CallKind,
  type MockCall,
  type MockProvider,
  type MockResult,
  type MockUsage,
  type Sleep,
} from "./mock.js";
export { emitPayload, setPayloadSink, type PayloadSink } from "./payload-sink.js";
export {
  VENDOR_OF,
  buildLivePrompt,
  copyKeys,
  createLiveProvider,
  extractJsonText,
  type LiveImage,
  type LiveOptions,
  type LivePrompt,
  type LiveProvider,
  type Vendor,
} from "./live.js";
