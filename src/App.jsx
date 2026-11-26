import { useState, useRef, useCallback, useEffect, useMemo } from "react";
import * as AppConfig from "./config/appConfig";
import { CF_WORKER_CODE } from "./config/cloudflareWorkerCode";
import * as AppI18n from "./i18n";
import { useUndoRedoText } from "./hooks/useUndoRedoText";
import { getRuntimeConfig, setRuntimeConfig } from "./services/runtimeConfig";
import * as AppCore from "./services/appCore";
import { isObjectUrl, releaseObjectUrls, toBytes, toDataUrl } from "./services/imageRefs";
import { clearInputCache } from "./services/inputStore";
import { mono, S } from "./styles/appStyles";
import { AtlasThumbnailModal } from "./features/atlas/AtlasThumbnailModal";
import { CanvasPage } from "./features/canvas/CanvasPage";
import { HelpPage } from "./features/help/HelpPage";
import { ImagePreviewModal, TurnPanel, buildTurnPreviewItems, normalizePreviewPayload } from "./features/history/components";
import { EvalPage } from "./features/eval/EvalPage";
import { EvalScoreContext } from "./features/eval/scoreContext";
import { useEvalData } from "./features/eval/useEvalData";
import { buildEvalRunTurns } from "./services/evalCore";
import { ApiKeyModal, DetectTemplateEditorModal, DetectTextCasesModal, GptAssistModal, InputImagesModal, PromptImageEditorModal, SelectionLimitModal, SettingsModal, StyleTemplateEditorModal, TemplateEditorModal } from "./features/settings/components";
import { SpriteSplitModal } from "./features/split/SpriteSplitModal";
import { useTaskQueue } from "./features/tasks/useTaskQueue";
import { ModelChip } from "./features/workspace/ModelChip";
import { PromptTextWithChips, TokenPromptInput } from "./features/workspace/promptControls";
import { ChatMessageCard } from "./features/chat/ChatMessageCard";

const {
  IMAGE_MODELS,
  IMAGE_MODEL_ROWS,
  PROVIDER_COLORS,
  LOCAL_STATE_KEY,
  DEFAULT_PROXY_URL,
  DEFAULT_SELECTED_MODELS,
  DEFAULT_MODEL_COUNTS,
  COUNT_OPTIONS,
  ASPECT_RATIO_OPTIONS,
  DEFAULT_TASK_MODE,
  DEFAULT_COMPARE_PROMPTS,
  MAX_COMPARE_PROMPTS,
  DEFAULT_LAST_EDITED_COUNT,
  DEFAULT_ASPECT_RATIO,
  DEFAULT_QWEN_PROMPT_EXTEND,
  DEFAULT_QWEN_PROMPT_EXTEND_MODE,
  DEFAULT_API_PLATFORM,
  DEFAULT_API_BASE_URLS,
  DEFAULT_API_BASE_URL,
  DEFAULT_API_KEY,
  DEFAULT_API_KEYS,
  DEFAULT_MODEL_GROUP_PLATFORMS,
  MODEL_GROUPS,
  normalizeGroupPlatforms,
  DEFAULT_GPT_ASSIST_MODEL,
  DEFAULT_BAILIAN_ASSIST_MODEL,
  DEFAULT_CHAT_MODEL,
  CHAT_HISTORY_FOLDER_NAME,
  DETECT_MODELS,
  DEFAULT_SELECTED_DETECT_MODELS,
  getDetectModel,
  normalizeSelectedDetectModels,
  DEFAULT_DETECTION_TEMPLATES,
  MAX_DETECTION_TEMPLATES,
  MAX_DETECT_IMAGES_PER_BATCH,
  MAX_DETECT_TEXT_CASES,
  DEFAULT_DETECT_RESULT_FIELD,
  DEFAULT_GPT_ASSIST_PROMPT,
  DEFAULT_GPT_ASSIST_SEND_PROMPT_TEXT,
  DEFAULT_GPT_ASSIST_SEND_PROMPT_IMAGE,
  DEFAULT_AGENT_SKILL,
  DEFAULT_AGENT_PROMPT_COUNT,
  DEFAULT_AGENT_SEND_IMAGE,
  DEFAULT_STYLE_THEME_ASSIST_PROMPT,
  PROMPT_EDITOR_MIN_HEIGHT,
  MAX_TEMPLATES,
  MAX_STYLE_TEMPLATES,
  STYLE_THEME_SLOTS,
  MAX_STYLE_REFERENCE_IMAGES,
  MAX_ATLAS_SELECTED_IMAGES,
  MAX_INPUT_IMAGES_PER_BATCH,
  INPUT_IMAGE_EDITOR_COLORS,
  MAX_SPLIT_EXPORT_ITEMS,
  MAX_CLUSTERED_SPLIT_ITEMS,
  SPLIT_SHAPE_MODE_ORDER,
  SPLIT_RENDER_MODE_ORDER,
  SPLIT_GROUP_MODE_ORDER,
  DEFAULT_SPLIT_SHAPE_MODE,
  DEFAULT_SPLIT_RENDER_MODE,
  DEFAULT_SPLIT_GROUP_MODE,
  DEFAULT_SPLIT_BG_COLOR,
  TEMPLATE_FILE_NAME,
  STYLE_TEMPLATE_FILE_NAME,
  GPT_ASSIST_FILE_NAME,
  API_CONFIG_FILE_NAME,
  DEFAULT_TEMPLATES,
  DEFAULT_STYLE_TEMPLATES,
  DEFAULT_STYLE_THEMES,
  NANO_PRO_OFFICIAL_MODEL_ID,
  NANO_PRO_LEGACY_MODEL_IDS,
  DEFAULT_UI_LANGUAGE,
  UI_LANGUAGE_PREF_VERSION,
} = AppConfig;

const {
  I18nContext,
  UI_TEXT,
  interpolateTemplate,
  translateUiText,
  normalizeUiLanguage,
  useI18n,
  formatUiTime,
  formatUiDateTime,
  getDefaultTemplateTitle,
  getDefaultStyleTemplateTitle,
  getLocalizedTemplateTitle,
  getLocalizedPromptLabel,
  getLocalizedStatusLabel,
  localizeRuntimeMessage,
} = AppI18n;

const {
  fileToBase64,
  stripBase64Prefix,
  getMimeFromDataUrl,
  isAbortError,
  sleep,
  shouldRetryApiFailure,
  normalizeApiBaseUrl,
  normalizeApiPlatform,
  getDefaultApiBaseUrl,
  resolveApiBaseUrl,
  normalizeApiKey,
  normalizeApiKeys,
  mergeApiKeys,
  getApiKeyForPlatform,
  getAssistPlatformOrder,
  resolveTextAssistTargetPath,
  resolveTextAssistModelId,
  isModelAvailableOnPlatform,
  getModelApiPlatform,
  getApiConfigForPlatform,
  getModelPlatformCandidates,
  normalizeAspectRatio,
  normalizeModelId,
  supportsOpenAiImageEdits,
  isQwenImageModel,
  roundBailianSize,
  getBailianAspectRatioSize,
  getBailianImageInputLimit,
  getBailianImageSize,
  getGeminiModelCandidates,
  mergePromptWithAspectRatio,
  normalizeGptAssistPrompt,
  normalizeGptAssistFlag,
  normalizeStyleThemeAssistPrompt,
  extractPlaceholderTokens,
  applyPlaceholderReplacements,
  clearPlaceholderValues,
  expandPlaceholderValues,
  getFilledPlaceholderTokens,
  splitPromptByPlaceholders,
  assistantMessageToText,
  parseJsonFromText,
  parseThemeSuggestions,
  normalizeImageInputs,
  injectThemeIntoPrompt,
  buildStylePromptVariants,
  formatAtlasFolderName,
  buildAtlasImageFileStem,
  loadImageElement,
  normalizeEditorRect,
  isEditorRectValid,
  getInputImageEditorStrokeWidth,
  drawInputImageEditorShape,
  applyInputImageEditorOperation,
  cropInputImageDataUrl,
  createAtlasThumbnailDataUrl,
  buildProxyHeaders,
  readProxyResponse,
  postJsonWithRetry,
  postFormDataWithRetry,
  downloadDataUrl,
  downloadImageUrl,
  normalizeImageValue,
  extractImageCandidates,
  blobToDataUrl,
  proxyFetchImageAsDataUrl,
  buildWorkerImageProxyUrl,
  getMedianNumber,
  colorDistanceSq,
  rgbToHexColor,
  getPercentileNumber,
  collectBorderPalette,
  getMinPaletteDistanceSq,
  refineForegroundMask,
  mergeNearbyBounds,
  clampByte,
  blurImageData3x3,
  applySharpenToImageData,
  renderDataUrlOnBackground,
  enhanceSplitImageDataUrl,
  buildForegroundMask,
  collectSubjectBounds,
  normalizeSplitShapeMode,
  normalizeSplitRenderMode,
  normalizeSplitGroupMode,
  buildSteppedPolygonMask,
  buildPolygonMaskedImage,
  getSplitShapeDataUrl,
  buildSplitProcessPreview,
  buildSplitProcessPreviewForShape,
  getSplitItemBaseSize,
  getSplitItemSourceByShape,
  composeMergedSplitField,
  buildClusteredSplitItems,
  buildClusterProcessPreview,
  splitImageBySubjects,
  resolveSplitSourceDataUrl,
  buildSplitItemDisplayList,
  buildRemovedDisplayImage,
  normalizePromptVariant,
  getComposerPromptVariants,
  getTurnPromptVariants,
  getTurnMode,
  getResultPromptKey,
  buildTurnImageKey,
  buildTurnTaskKey,
  toPersistableTurns,
  toLightweightTurns,
  safeName,
  buildResultFileStem,
  isSameResultTask,
  normalizeTemplate,
  normalizeTemplates,
  normalizeStyleTemplate,
  normalizeStyleTemplates,
  pickStyleTemplateId,
  normalizeStyleThemes,
  pickTemplateId,
  getTurnDirName,
  dataUrlToBytes,
  extFromUrl,
  fetchImageBytes,
  supportsFileSystemAccess,
  ensureDirectoryPermission,
  writeTextFile,
  writeBinaryFile,
  saveTurnToLocalFolder,
  saveSplitHistoryToLocalFolder,
  fileToDataUrlFromFile,
  loadSplitHistoryFromLocalFolder,
  callChatCompletion,
  buildChatUserMessage,
  buildDetectionRequestText,
  judgeDetectionOutput,
  saveChatToLocalFolder,
  loadChatFromLocalFolder,
  getChatDirName,
  normalizeDetectionTemplates,
  loadDetectionTemplatesFromLocalFolder,
  saveDetectionTemplatesToLocalFolder,
  callWan21ImageSuperResolution,
  loadTurnsFromLocalFolder,
  loadTemplatesFromLocalFolder,
  saveTemplatesToLocalFolder,
  loadStyleTemplatesFromLocalFolder,
  saveStyleTemplatesToLocalFolder,
  loadGptAssistFromLocalFolder,
  saveGptAssistToLocalFolder,
  loadAgentSkillFromLocalFolder,
  saveAgentSkillToLocalFolder,
  callAgentAssistWithFallback,
  normalizeAgentSkill,
  normalizeAgentPromptCount,
  loadApiConfigFromLocalFolder,
  saveApiConfigToLocalFolder,
  downloadAllAsZip,
  downloadSplitItemsAsZip,
  downloadSplitItemsAsFiles,
  callTextAssistAPI,
  callThemeAssistAPI,
  callTextAssistWithFallback,
  callThemeAssistWithFallback,
  callChatAPI,
  collectImagesApiResponseImages,
  finalizeImagesApiResponse,
  resolveEditImageDataUrls,
  appendImageToFormData,
  callOpenAiImageEditAPI,
  callImagesAPI,
  callBailianImageAPI,
  callGeminiAPI,
  callMidjourneyAPI,
  callReplicateNanoBananaAPI,
  generateImage,
} = AppCore;

function hashSplitHistorySource(value = "") {
  const text = typeof value === "string" ? value : "";
  if (!text) return "";
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function getSplitHistorySourceHash(record = {}) {
  return record.sourceHash || hashSplitHistorySource(record.originalImage || record.sourceImage || "");
}

function getSplitHistoryMergeKey(record = {}) {
  const sourceHash = getSplitHistorySourceHash(record);
  if (sourceHash) return `hash:${sourceHash}`;
  const sourceKey = typeof record.sourceKey === "string" ? record.sourceKey.trim() : "";
  if (sourceKey) return `key:${sourceKey}`;
  const stem = typeof record.fileStem === "string" ? record.fileStem.trim() : "";
  const width = Number(record.width) || 0;
  const height = Number(record.height) || 0;
  return stem && width && height ? `meta:${stem}:${width}x${height}` : "";
}

function mergeSplitHistoryRecords(existing = {}, incoming = {}) {
  const incomingMode = normalizeSplitGroupMode(incoming.groupMode);
  const existingSplitItems = Array.isArray(existing.splitItems) ? existing.splitItems : [];
  const existingClusterItems = Array.isArray(existing.clusterItems) ? existing.clusterItems : [];
  const incomingItems = Array.isArray(incoming.items) ? incoming.items : [];
  const incomingSplitItems = Array.isArray(incoming.splitItems) && incoming.splitItems.length
    ? incoming.splitItems
    : incomingMode === "standard"
      ? incomingItems
      : [];
  const incomingClusterItems = Array.isArray(incoming.clusterItems) && incoming.clusterItems.length
    ? incoming.clusterItems
    : incomingMode === "cluster"
      ? incomingItems
      : [];
  const splitItems = incomingSplitItems.length ? incomingSplitItems : existingSplitItems;
  const clusterItems = incomingClusterItems.length ? incomingClusterItems : existingClusterItems;
  const activeItems = incomingMode === "cluster"
    ? (clusterItems.length ? clusterItems : splitItems)
    : (splitItems.length ? splitItems : clusterItems);

  return {
    ...existing,
    ...incoming,
    id: existing.id || incoming.id,
    folderName: existing.folderName || incoming.folderName,
    createdAt: Number(existing.createdAt) || Number(incoming.createdAt) || Date.now(),
    sourceKey: incoming.sourceKey || existing.sourceKey || "",
    sourceHash: getSplitHistorySourceHash(incoming) || getSplitHistorySourceHash(existing),
    processImage: incoming.processImage || existing.processImage || "",
    clusterProcessImage: incoming.clusterProcessImage || existing.clusterProcessImage || "",
    absorbedProcessImage: incoming.absorbedProcessImage || existing.absorbedProcessImage || "",
    splitItems,
    clusterItems,
    items: activeItems,
    itemCount: activeItems.length || Number(incoming.itemCount) || Number(existing.itemCount) || 0,
    groupMode: clusterItems.length ? "cluster" : incomingMode,
    timing: {
      ...(existing.timing || {}),
      ...(incoming.timing || {}),
    },
    upscaledItems: Array.isArray(incoming.upscaledItems) && incoming.upscaledItems.length
      ? incoming.upscaledItems
      : Array.isArray(existing.upscaledItems)
        ? existing.upscaledItems
        : [],
    upscaleError: typeof incoming.upscaleError === "string" && incoming.upscaleError
      ? incoming.upscaleError
      : typeof existing.upscaleError === "string"
        ? existing.upscaleError
        : "",
    upscaleErrorAt: Number(incoming.upscaleErrorAt) || Number(existing.upscaleErrorAt) || 0,
  };
}

function upsertSplitHistoryRecord(records = [], saved = {}) {
  const savedKey = getSplitHistoryMergeKey(saved);
  const rest = [];
  let merged = saved;
  (Array.isArray(records) ? records : []).forEach((record) => {
    const sameSource = savedKey && getSplitHistoryMergeKey(record) === savedKey;
    const sameId = (record.id || record.folderName) === (saved.id || saved.folderName);
    if (sameSource || sameId) {
      merged = mergeSplitHistoryRecords(record, merged);
      return;
    }
    rest.push(record);
  });
  return [merged, ...rest].slice(0, 30);
}

function consolidateSplitHistoryRecords(records = []) {
  return (Array.isArray(records) ? records : []).reduce(
    (next, record) => upsertSplitHistoryRecord(next, record),
    []
  );
}

// 画布(Canvas)入口暂时隐藏；代码保留，改回 true 即可恢复导航标签。
const SHOW_CANVAS_TAB = false;

// ─── Components ───
// ─── Main App ───
export default function App() {
  const promptEditor = useUndoRedoText("");
  const compareAEditor = useUndoRedoText(DEFAULT_COMPARE_PROMPTS[0]);
  const compareBEditor = useUndoRedoText(DEFAULT_COMPARE_PROMPTS[1]);
  const compareCEditor = useUndoRedoText(DEFAULT_COMPARE_PROMPTS[2]);
  const compareDEditor = useUndoRedoText(DEFAULT_COMPARE_PROMPTS[3]);
  const compareEEditor = useUndoRedoText(DEFAULT_COMPARE_PROMPTS[4]);
  const compareFEditor = useUndoRedoText(DEFAULT_COMPARE_PROMPTS[5]);
  const compareGEditor = useUndoRedoText(DEFAULT_COMPARE_PROMPTS[6]);
  const compareHEditor = useUndoRedoText(DEFAULT_COMPARE_PROMPTS[7]);
  const compareIEditor = useUndoRedoText(DEFAULT_COMPARE_PROMPTS[8]);
  const compareJEditor = useUndoRedoText(DEFAULT_COMPARE_PROMPTS[9]);
  const compareKEditor = useUndoRedoText(DEFAULT_COMPARE_PROMPTS[10]);
  const compareLEditor = useUndoRedoText(DEFAULT_COMPARE_PROMPTS[11]);
  const compareEditors = [compareAEditor, compareBEditor, compareCEditor, compareDEditor, compareEEditor, compareFEditor, compareGEditor, compareHEditor, compareIEditor, compareJEditor, compareKEditor, compareLEditor];
  const [compareCount, setCompareCount] = useState(2);
  const prompt = promptEditor.value;
  const comparePrompts = useMemo(
    () => compareEditors.map((ed) => ed.value),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [compareAEditor.value, compareBEditor.value, compareCEditor.value, compareDEditor.value, compareEEditor.value, compareFEditor.value, compareGEditor.value, compareHEditor.value]
  );
  const [activePage, setActivePage] = useState("workspace");
  // ─── 批量检测 Tab 状态 ───
  const chatEditor = useUndoRedoText("");
  const chatInputRef = useRef(null);
  const chatImageInputRef = useRef(null);
  const [chatImages, setChatImages] = useState([]);
  const [showChatImageModal, setShowChatImageModal] = useState(false);
  const [showChatImageEditor, setShowChatImageEditor] = useState(false);
  const [chatImageEditorIndex, setChatImageEditorIndex] = useState(0);
  // 批量文本检测用例（与 chatImages 互斥）。chatTextCasesRaw 留着原文，
  // 便于再次打开弹窗时接着改。与 chatImages 一样刻意不进 localStorage。
  const [chatTextCases, setChatTextCases] = useState([]);
  const [chatTextCasesRaw, setChatTextCasesRaw] = useState("");
  const [showChatTextModal, setShowChatTextModal] = useState(false);
  // 比对字段名在检测 tab 内联可改：模版编辑器 gate 在「已连接历史文件夹」上，
  // 把唯一入口放那儿会让没连文件夹的人根本改不了字段名（只能用默认 result）。
  // 选中模版时用模版的值回填，但随时可覆盖。
  const [chatResultField, setChatResultField] = useState(DEFAULT_DETECT_RESULT_FIELD);
  // 评测集用 top-level "compare": ["tag"] 声明只判哪些字段（零配置的来源）。
  const [chatCompareFields, setChatCompareFields] = useState([]);
  const [chatMessages, setChatMessages] = useState([]);
  const [chatSending, setChatSending] = useState(false);
  const chatSeqRef = useRef(1);
  const [detectTemplates, setDetectTemplates] = useState(() => normalizeDetectionTemplates(DEFAULT_DETECTION_TEMPLATES));
  const [activeDetectTemplateId, setActiveDetectTemplateId] = useState(null);
  // 检测模型多选：勾两个就把同一批用例各跑一遍，记录里按模型分段，方便对比两条链路的判准。
  const [selectedDetectModels, setSelectedDetectModels] = useState(DEFAULT_SELECTED_DETECT_MODELS);
  const [uiLanguage, setUiLanguage] = useState(DEFAULT_UI_LANGUAGE);
  const [taskMode, setTaskMode] = useState(DEFAULT_TASK_MODE);
  const [apiBaseUrl, setApiBaseUrl] = useState(DEFAULT_API_BASE_URL);
  const [apiKeys, setApiKeys] = useState(DEFAULT_API_KEYS);
  const [draftApiKeys, setDraftApiKeys] = useState(DEFAULT_API_KEYS);
  const [groupPlatforms, setGroupPlatforms] = useState(DEFAULT_MODEL_GROUP_PLATFORMS);
  const [apiKeySavedAt, setApiKeySavedAt] = useState(null);
  const [showApiModal, setShowApiModal] = useState(false);
  const [gptAssistPrompt, setGptAssistPrompt] = useState(DEFAULT_GPT_ASSIST_PROMPT);
  const [draftGptAssistPrompt, setDraftGptAssistPrompt] = useState(DEFAULT_GPT_ASSIST_PROMPT);
  const [gptAssistSendPromptText, setGptAssistSendPromptText] = useState(DEFAULT_GPT_ASSIST_SEND_PROMPT_TEXT);
  const [draftGptAssistSendPromptText, setDraftGptAssistSendPromptText] = useState(DEFAULT_GPT_ASSIST_SEND_PROMPT_TEXT);
  const [gptAssistSendPromptImage, setGptAssistSendPromptImage] = useState(DEFAULT_GPT_ASSIST_SEND_PROMPT_IMAGE);
  const [draftGptAssistSendPromptImage, setDraftGptAssistSendPromptImage] = useState(DEFAULT_GPT_ASSIST_SEND_PROMPT_IMAGE);
  const [styleThemeAssistPrompt, setStyleThemeAssistPrompt] = useState(DEFAULT_STYLE_THEME_ASSIST_PROMPT);
  const [draftStyleThemeAssistPrompt, setDraftStyleThemeAssistPrompt] = useState(DEFAULT_STYLE_THEME_ASSIST_PROMPT);
  const [gptAssistSavedAt, setGptAssistSavedAt] = useState(null);
  const [showGptAssistModal, setShowGptAssistModal] = useState(false);
  const [gptAssistBusy, setGptAssistBusy] = useState(false);
  // Agent 模式：skill 文本 + 生成条数 + 生成结果（结果只在内存里，不落盘）。
  const [agentSkill, setAgentSkill] = useState(DEFAULT_AGENT_SKILL);
  const [draftAgentSkill, setDraftAgentSkill] = useState(DEFAULT_AGENT_SKILL);
  const [agentPromptCount, setAgentPromptCount] = useState(DEFAULT_AGENT_PROMPT_COUNT);
  const [draftAgentPromptCount, setDraftAgentPromptCount] = useState(DEFAULT_AGENT_PROMPT_COUNT);
  const [agentSendImage, setAgentSendImage] = useState(DEFAULT_AGENT_SEND_IMAGE);
  const [draftAgentSendImage, setDraftAgentSendImage] = useState(DEFAULT_AGENT_SEND_IMAGE);
  const [agentResults, setAgentResults] = useState([]);
  const [agentBusy, setAgentBusy] = useState(false);
  const [agentMsg, setAgentMsg] = useState("");
  const [styleThemeAssistBusy, setStyleThemeAssistBusy] = useState(false);
  const [styleThemeSeedInput, setStyleThemeSeedInput] = useState("");
  const [templates, setTemplates] = useState(normalizeTemplates(DEFAULT_TEMPLATES));
  const [activeTemplateId, setActiveTemplateId] = useState(null);
  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [editingTemplateId, setEditingTemplateId] = useState(null);
  const [templateDraft, setTemplateDraft] = useState({ title: "", body: "", backup: "", memo: "" });
  const [styleTemplates, setStyleTemplates] = useState(normalizeStyleTemplates(DEFAULT_STYLE_TEMPLATES));
  const [activeStyleTemplateId, setActiveStyleTemplateId] = useState(DEFAULT_STYLE_TEMPLATES[0]?.id || null);
  const [showStyleTemplateModal, setShowStyleTemplateModal] = useState(false);
  const [editingStyleTemplateId, setEditingStyleTemplateId] = useState(null);
  const [styleTemplateDraft, setStyleTemplateDraft] = useState({ title: "", body: "" });
  const [showDetectTemplateModal, setShowDetectTemplateModal] = useState(false);
  const [editingDetectTemplateId, setEditingDetectTemplateId] = useState(null);
  const [detectTemplateDraft, setDetectTemplateDraft] = useState({ title: "", body: "", resultField: DEFAULT_DETECT_RESULT_FIELD });
  const [styleThemes, setStyleThemes] = useState(normalizeStyleThemes(DEFAULT_STYLE_THEMES));
  const [uploadedInputImages, setUploadedInputImages] = useState([]);
  const [uploadedImage, setUploadedImage] = useState(null);
  const [uploadedPreview, setUploadedPreview] = useState(null);
  const [styleReferenceImages, setStyleReferenceImages] = useState([]);
  const [showInputImageModal, setShowInputImageModal] = useState(false);
  const [showInputImageEditor, setShowInputImageEditor] = useState(false);
  const [inputImageEditorIndex, setInputImageEditorIndex] = useState(0);
  const [showStyleReferenceModal, setShowStyleReferenceModal] = useState(false);
  const [selectedModels, setSelectedModels] = useState(DEFAULT_SELECTED_MODELS);
  const [modelCounts, setModelCounts] = useState(DEFAULT_MODEL_COUNTS);
  const [lastEditedCount, setLastEditedCount] = useState(DEFAULT_LAST_EDITED_COUNT);
  const [aspectRatio, setAspectRatio] = useState(DEFAULT_ASPECT_RATIO);
  const [qwenPromptExtend, setQwenPromptExtend] = useState(DEFAULT_QWEN_PROMPT_EXTEND);
  const [qwenPromptExtendMode, setQwenPromptExtendMode] = useState(DEFAULT_QWEN_PROMPT_EXTEND_MODE);
  const [turns, setTurns] = useState([]);
  const [activeTurnId, setActiveTurnId] = useState(null);
  const [historyLimit, setHistoryLimit] = useState(4);
  const [previewImage, setPreviewImage] = useState(null);
  const [canvasImportQueue, setCanvasImportQueue] = useState([]);
  const [showSettings, setShowSettings] = useState(false);
  const [proxyUrl, setProxyUrl] = useState(DEFAULT_PROXY_URL);
  const [historyDirHandle, setHistoryDirHandle] = useState(null);
  const [historyDirName, setHistoryDirName] = useState("");
  const [historyFolderMsg, setHistoryFolderMsg] = useState("");
  const [isPickingHistoryFolder, setIsPickingHistoryFolder] = useState(false);
  const [hiddenTurnIds, setHiddenTurnIds] = useState([]);
  const [selectedAtlasItems, setSelectedAtlasItems] = useState([]);
  const [atlasThumbnail, setAtlasThumbnail] = useState(null);
  const [atlasBusy, setAtlasBusy] = useState(false);
  const [showSelectionLimitModal, setShowSelectionLimitModal] = useState(false);
  const [showAtlasThumbnailModal, setShowAtlasThumbnailModal] = useState(false);
  const [retryingImageKeys, setRetryingImageKeys] = useState(new Set());
  const [splittingImageKeys, setSplittingImageKeys] = useState(new Set());
  const [showSplitModal, setShowSplitModal] = useState(false);
  const [splitFromViewer, setSplitFromViewer] = useState(false);
  const [splitBusy, setSplitBusy] = useState(false);
  const [splitExporting, setSplitExporting] = useState(false);
  const [splitEnhancing, setSplitEnhancing] = useState(false);
  const [splitEnhanceEnabled, setSplitEnhanceEnabled] = useState(true);
  const [splitUseRemovedSource, setSplitUseRemovedSource] = useState(false);
  const [splitRenderMode, setSplitRenderMode] = useState(DEFAULT_SPLIT_RENDER_MODE);
  const [splitShapeMode, setSplitShapeMode] = useState(DEFAULT_SPLIT_SHAPE_MODE);
  const [splitGroupMode, setSplitGroupMode] = useState("cluster");
  const [splitBackgroundColor, setSplitBackgroundColor] = useState(DEFAULT_SPLIT_BG_COLOR);
  const [splitSelectedItemIds, setSplitSelectedItemIds] = useState(new Set());
  const [splitUndoStack, setSplitUndoStack] = useState([]);
  const [splitStatusText, setSplitStatusText] = useState("");
  const [splitStatusTone, setSplitStatusTone] = useState("info");
  const [splitTiming, setSplitTiming] = useState({ splitMs: null, clusterMs: null });
  const [splitHistoryRecords, setSplitHistoryRecords] = useState([]);
  const [splitHistorySaving, setSplitHistorySaving] = useState(false);
  const [splitHistoryUpscalingIds, setSplitHistoryUpscalingIds] = useState(new Set());
  const [splitContext, setSplitContext] = useState({
    key: "",
    image: "",
    originalImage: "",
    sourceImage: "",
    processBaseImage: "",
    processImage: "",
    clusterProcessImage: "",
    absorbedProcessImage: "",
    removedBaseImage: "",
    removedEnhancedImage: "",
    removedImage: "",
    baseItems: [],
    items: [],
    clusterStageItems: [],
    absorbedStageItems: [],
    fileStem: "image",
    turnId: "",
    turnSeq: 0,
    modelId: "",
    modelName: "",
    promptKey: "single",
    promptText: "",
    theme: "",
    index: 1,
    width: 0,
    height: 0,
  });
  const fileRef = useRef(null);
  const activePromptFieldRef = useRef("single");
  const composerSectionRef = useRef(null);
  const promptInputRef = useRef(null);
  const compareAInputRef = useRef(null);
  const compareBInputRef = useRef(null);
  const compareCInputRef = useRef(null);
  const compareDInputRef = useRef(null);
  const compareEInputRef = useRef(null);
  const compareFInputRef = useRef(null);
  const compareGInputRef = useRef(null);
  const compareHInputRef = useRef(null);
  const compareIInputRef = useRef(null);
  const compareJInputRef = useRef(null);
  const compareKInputRef = useRef(null);
  const compareLInputRef = useRef(null);
  const compareInputRefs = [compareAInputRef, compareBInputRef, compareCInputRef, compareDInputRef, compareEInputRef, compareFInputRef, compareGInputRef, compareHInputRef, compareIInputRef, compareJInputRef, compareKInputRef, compareLInputRef];
  const seqRef = useRef(1);
  const isPickingHistoryFolderRef = useRef(false);
  const hasAutoPromptedHistoryFolderRef = useRef(false);
  const splitHistoryAutoSavedNonceRef = useRef(0);
  const splitHistoryAutoSavingNonceRef = useRef(0);
  const [splitHistoryAutoSaveNonce, setSplitHistoryAutoSaveNonce] = useState(0);
  const t = useCallback((key, params) => translateUiText(uiLanguage, key, params), [uiLanguage]);

  const { isProcessing, cancelModelTask, abortTurnTasks } = useTaskQueue({
    turns,
    setTurns,
    apiKeys,
    groupPlatforms,
    historyDirHandle,
    setHistoryFolderMsg,
    t,
  });

  const insertPlaceholderChip = useCallback(() => {
    if (taskMode === "compare") {
      const idx = typeof activePromptFieldRef.current === "number" ? activePromptFieldRef.current : 0;
      compareInputRefs[idx]?.current?.insertPlaceholder?.();
      return;
    }
    promptInputRef.current?.insertPlaceholder?.();
  }, [taskMode, compareInputRefs]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(LOCAL_STATE_KEY);
      if (raw) {
        const saved = JSON.parse(raw);
        if (typeof saved.historyLimit === "number") setHistoryLimit(saved.historyLimit);
        if (Array.isArray(saved.selectedModels) && saved.selectedModels.length) {
          const availableModelIds = new Set(IMAGE_MODELS.map((model) => model.id));
          const migrated = Array.from(
            new Set(saved.selectedModels.map((id) => normalizeModelId(id)).filter((id) => availableModelIds.has(id))),
          );
          setSelectedModels(migrated.length ? migrated : DEFAULT_SELECTED_MODELS);
        }
        if (saved.modelCounts && typeof saved.modelCounts === "object") {
          const migratedCounts = { ...saved.modelCounts };
          if (typeof migratedCounts["nano-banana-pro-all"] === "number" && typeof migratedCounts[NANO_PRO_OFFICIAL_MODEL_ID] !== "number") {
            migratedCounts[NANO_PRO_OFFICIAL_MODEL_ID] = migratedCounts["nano-banana-pro-all"];
          }
          if (typeof migratedCounts["gemini-3-pro-preview"] === "number" && typeof migratedCounts[NANO_PRO_OFFICIAL_MODEL_ID] !== "number") {
            migratedCounts[NANO_PRO_OFFICIAL_MODEL_ID] = migratedCounts["gemini-3-pro-preview"];
          }
          if (
            typeof migratedCounts["qwen-image-3.0"] === "number" &&
            typeof migratedCounts["qwen-image-3.0-pro"] !== "number"
          ) {
            migratedCounts["qwen-image-3.0-pro"] = migratedCounts["qwen-image-3.0"];
          }
          if (
            typeof migratedCounts["doubao-seedream-4-0-250828"] === "number" &&
            typeof migratedCounts["qwen-image-3.0-pro"] !== "number"
          ) {
            migratedCounts["qwen-image-3.0-pro"] = migratedCounts["doubao-seedream-4-0-250828"];
          }
          const retiredQwenCount = migratedCounts["qwen-image-2.0"]
            ?? migratedCounts["qwen-image-2.0-pro"]
            ?? migratedCounts["qwen-image-plus"]
            ?? migratedCounts["qwen-image-max"];
          if (typeof retiredQwenCount === "number" && typeof migratedCounts["qwen-image-3.0-pro"] !== "number") {
            migratedCounts["qwen-image-3.0-pro"] = retiredQwenCount;
          }
          setModelCounts((prev) => ({ ...prev, ...migratedCounts }));
        }
        if (saved.taskMode === "single" || saved.taskMode === "compare" || saved.taskMode === "style") setTaskMode(saved.taskMode);
        if (saved.comparePrompts) {
          if (Array.isArray(saved.comparePrompts)) {
            saved.comparePrompts.slice(0, MAX_COMPARE_PROMPTS).forEach((v, i) => {
              if (typeof v === "string") compareEditors[i].resetText(v);
            });
            if (typeof saved.compareCount === "number" && saved.compareCount >= 2 && saved.compareCount <= MAX_COMPARE_PROMPTS) {
              setCompareCount(saved.compareCount);
            }
          } else if (typeof saved.comparePrompts === "object") {
            if (typeof saved.comparePrompts.a === "string") compareEditors[0].resetText(saved.comparePrompts.a);
            if (typeof saved.comparePrompts.b === "string") compareEditors[1].resetText(saved.comparePrompts.b);
          }
        }
        if (typeof saved.prompt === "string") promptEditor.resetText(saved.prompt);
        if (Array.isArray(saved.styleThemes)) {
          setStyleThemes(normalizeStyleThemes(saved.styleThemes));
        }
        if (Array.isArray(saved.styleReferenceImages)) {
          setStyleReferenceImages(
            saved.styleReferenceImages
              .map((item) => (typeof item === "string" ? item : ""))
              .filter(Boolean)
              .slice(0, MAX_STYLE_REFERENCE_IMAGES)
          );
        }
        if (typeof saved.apiBaseUrl === "string" && saved.apiBaseUrl.trim()) {
          setApiBaseUrl(resolveApiBaseUrl(saved.apiBaseUrl));
        } else {
          setApiBaseUrl(DEFAULT_API_BASE_URL);
        }
        if (typeof saved.lastEditedCount === "number") {
          setLastEditedCount(Math.max(1, Math.min(8, Number(saved.lastEditedCount) || 1)));
        }
        if (typeof saved.aspectRatio === "string" || typeof saved.geminiAspectRatio === "string") {
          setAspectRatio(normalizeAspectRatio(saved.aspectRatio ?? saved.geminiAspectRatio));
        }
        if (saved.groupPlatforms && typeof saved.groupPlatforms === "object") {
          setGroupPlatforms(normalizeGroupPlatforms(saved.groupPlatforms));
        }
        if (typeof saved.qwenPromptExtend === "boolean") setQwenPromptExtend(saved.qwenPromptExtend);
        if (saved.qwenPromptExtendMode === "direct" || saved.qwenPromptExtendMode === "agent") {
          setQwenPromptExtendMode(saved.qwenPromptExtendMode);
        }
        // 检测模型选择：normalize 会丢掉已下线的 id，空了回到默认（老用户没有这个字段，也走默认）。
        if (Array.isArray(saved.selectedDetectModels)) {
          setSelectedDetectModels(normalizeSelectedDetectModels(saved.selectedDetectModels));
        }
        if (typeof saved.proxyUrl === "string" && saved.proxyUrl.trim()) setProxyUrl(saved.proxyUrl);
        if (typeof saved.uiLanguage === "string" && saved.uiLanguagePref === UI_LANGUAGE_PREF_VERSION) setUiLanguage(normalizeUiLanguage(saved.uiLanguage));
        if (typeof saved.nextSeq === "number" && Number.isFinite(saved.nextSeq)) seqRef.current = saved.nextSeq;
      } else {
        const s = getRuntimeConfig().proxyUrl;
        if (s) setProxyUrl(s);
      }
    } catch {}
  }, []);
  useEffect(() => {
    setRuntimeConfig({
      proxyUrl,
      apiBaseUrl,
      apiPlatform: DEFAULT_API_PLATFORM,
      apiKeys,
    });
  }, [apiBaseUrl, apiKeys, proxyUrl]);
  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.lang = uiLanguage === "zh" ? "zh-CN" : "en";
    }
  }, [uiLanguage]);
  useEffect(() => {
    const state = {
      historyLimit,
      selectedModels,
      modelCounts,
      prompt,
      taskMode,
      comparePrompts,
      compareCount,
      styleThemes,
      styleReferenceImages,
      apiBaseUrl,
      lastEditedCount,
      aspectRatio,
      qwenPromptExtend,
      qwenPromptExtendMode,
      groupPlatforms,
      selectedDetectModels,
      proxyUrl,
      uiLanguage,
      uiLanguagePref: UI_LANGUAGE_PREF_VERSION,
      nextSeq: seqRef.current,
    };
    try {
      localStorage.setItem(LOCAL_STATE_KEY, JSON.stringify(state));
    } catch {}
  }, [historyLimit, selectedModels, modelCounts, prompt, taskMode, comparePrompts, compareCount, styleThemes, styleReferenceImages, apiBaseUrl, lastEditedCount, aspectRatio, qwenPromptExtend, qwenPromptExtendMode, groupPlatforms, selectedDetectModels, proxyUrl, uiLanguage]);

  useEffect(() => {
    if (selectedAtlasItems.length > 0) return;
    setAtlasThumbnail(null);
  }, [selectedAtlasItems.length]);

  const handleSaveApiKey = useCallback(() => {
    const nextKeys = normalizeApiKeys(draftApiKeys);
    setApiKeys(nextKeys);
    setDraftApiKeys(nextKeys);
    setApiKeySavedAt(Date.now());
  }, [draftApiKeys]);

  const handleSaveGptAssistPrompt = useCallback(() => {
    if (!historyDirHandle) {
      setHistoryFolderMsg(t("history.needFolderForGpt"));
      return;
    }
    const nextPrompt = normalizeGptAssistPrompt(draftGptAssistPrompt);
    const nextStyleThemePrompt = normalizeStyleThemeAssistPrompt(draftStyleThemeAssistPrompt);
    const nextSendPromptText = normalizeGptAssistFlag(draftGptAssistSendPromptText, DEFAULT_GPT_ASSIST_SEND_PROMPT_TEXT);
    const nextSendPromptImage = normalizeGptAssistFlag(draftGptAssistSendPromptImage, DEFAULT_GPT_ASSIST_SEND_PROMPT_IMAGE);
    setGptAssistPrompt(nextPrompt);
    setStyleThemeAssistPrompt(nextStyleThemePrompt);
    setGptAssistSendPromptText(nextSendPromptText);
    setGptAssistSendPromptImage(nextSendPromptImage);
    setDraftGptAssistPrompt(nextPrompt);
    setDraftStyleThemeAssistPrompt(nextStyleThemePrompt);
    setDraftGptAssistSendPromptText(nextSendPromptText);
    setDraftGptAssistSendPromptImage(nextSendPromptImage);
    const nextAgentSkill = normalizeAgentSkill(draftAgentSkill);
    const nextAgentCount = normalizeAgentPromptCount(draftAgentPromptCount);
    const nextAgentSendImage = normalizeGptAssistFlag(draftAgentSendImage, DEFAULT_AGENT_SEND_IMAGE);
    setAgentSkill(nextAgentSkill);
    setAgentPromptCount(nextAgentCount);
    setAgentSendImage(nextAgentSendImage);
    setDraftAgentSkill(nextAgentSkill);
    setDraftAgentPromptCount(nextAgentCount);
    setDraftAgentSendImage(nextAgentSendImage);
    setGptAssistSavedAt(Date.now());
    setShowGptAssistModal(false);
  }, [draftGptAssistPrompt, draftGptAssistSendPromptImage, draftGptAssistSendPromptText, draftStyleThemeAssistPrompt, draftAgentSkill, draftAgentPromptCount, draftAgentSendImage, historyDirHandle, t]);

  const openTemplateEditor = useCallback((templateId) => {
    if (!historyDirHandle) return;
    const template = templates.find((item) => item.id === templateId);
    if (!template) return;
    setEditingTemplateId(template.id);
    setTemplateDraft({
      title: getLocalizedTemplateTitle(template.title, template.id, uiLanguage, false),
      body: template.body || "",
      backup: template.backup || "",
      memo: template.memo || "",
    });
    setShowTemplateModal(true);
  }, [templates, historyDirHandle, uiLanguage]);

  const saveTemplateDraft = useCallback(() => {
    if (!editingTemplateId || !historyDirHandle) return;
    const title = templateDraft.title.trim() || getDefaultTemplateTitle(editingTemplateId, uiLanguage);
    const body = templateDraft.body || "";
    const backup = templateDraft.backup || "";
    const memo = templateDraft.memo || "";
    setTemplates((prev) => {
      return prev.map((item) => (item.id === editingTemplateId ? { ...item, title, body, backup, memo } : item));
    });
    if (activeTemplateId === editingTemplateId) {
      const promptA = body;
      const promptB = backup.trim() ? backup : promptA;
      if (taskMode === "compare") {
        if (comparePrompts[0] !== promptA) compareEditors[0].setText(promptA, { record: false });
        if (comparePrompts[1] !== promptB) compareEditors[1].setText(promptB, { record: false });
      } else if (prompt !== promptA) {
        promptEditor.setText(promptA, { record: false });
      }
    }
    setShowTemplateModal(false);
  }, [templateDraft, editingTemplateId, historyDirHandle, activeTemplateId, taskMode, comparePrompts, prompt, compareEditors, promptEditor, uiLanguage]);

  const openStyleTemplateEditor = useCallback((templateId) => {
    if (!historyDirHandle) return;
    const template = styleTemplates.find((item) => item.id === templateId);
    if (!template) return;
    setEditingStyleTemplateId(template.id);
    setStyleTemplateDraft({
      title: getLocalizedTemplateTitle(template.title, template.id, uiLanguage, true),
      body: template.body || "",
    });
    setShowStyleTemplateModal(true);
  }, [styleTemplates, historyDirHandle, uiLanguage]);

  const saveStyleTemplateDraft = useCallback(() => {
    if (!editingStyleTemplateId || !historyDirHandle) return;
    const title = styleTemplateDraft.title.trim() || getDefaultStyleTemplateTitle(editingStyleTemplateId, uiLanguage);
    const body = styleTemplateDraft.body || "";
    setStyleTemplates((prev) => prev.map((item) => (item.id === editingStyleTemplateId ? { ...item, title, body } : item)));
    if (activeStyleTemplateId === editingStyleTemplateId && prompt !== body) {
      promptEditor.setText(body, { record: false });
    }
    setShowStyleTemplateModal(false);
  }, [styleTemplateDraft, editingStyleTemplateId, historyDirHandle, activeStyleTemplateId, prompt, promptEditor, uiLanguage]);

  const selectTemplateUsage = useCallback((templateId) => {
    if (!historyDirHandle) return;
    if (activeTemplateId === templateId) return;
    const template = templates.find((item) => item.id === templateId);
    if (!template) return;
    setActiveTemplateId(template.id);
    const promptA = template.body || "";
    const promptB = template.backup?.trim() ? template.backup : promptA;
    if (taskMode === "compare") {
      if (comparePrompts[0] !== promptA) compareEditors[0].setText(promptA, { record: false });
      if (comparePrompts[1] !== promptB) compareEditors[1].setText(promptB, { record: false });
      return;
    }
    if (prompt !== promptA) promptEditor.setText(promptA, { record: false });
  }, [templates, taskMode, compareEditors, promptEditor, activeTemplateId, comparePrompts, prompt, historyDirHandle]);

  const selectStyleTemplateUsage = useCallback((templateId) => {
    if (!historyDirHandle) return;
    if (activeStyleTemplateId === templateId) {
      setActiveStyleTemplateId(null);
      return;
    }
    const template = styleTemplates.find((item) => item.id === templateId);
    if (!template) return;
    setActiveStyleTemplateId(template.id);
    const nextPrompt = template.body || "";
    if (prompt !== nextPrompt) promptEditor.setText(nextPrompt, { record: false });
  }, [historyDirHandle, activeStyleTemplateId, styleTemplates, prompt, promptEditor]);

  const syncTurnToTemplate = useCallback((turn) => {
    if (!historyDirHandle) return;
    if (getTurnMode(turn) === "style") {
      if (!activeStyleTemplateId) return;
      const basePrompt = typeof turn.styleBasePrompt === "string"
        ? turn.styleBasePrompt
        : getTurnPromptVariants(turn)[0]?.prompt || "";
      setStyleTemplates((prev) =>
        prev.map((item) =>
          item.id === activeStyleTemplateId
            ? { ...item, body: basePrompt }
            : item
        )
      );
      return;
    }
    if (!activeTemplateId) return;
    const variants = getTurnPromptVariants(turn);
    const primary = variants[0]?.prompt || "";
    const backup = variants[1]?.prompt || "";
    setTemplates((prev) =>
      prev.map((item) =>
        item.id === activeTemplateId
          ? { ...item, body: primary, backup }
          : item
      )
    );
  }, [activeTemplateId, activeStyleTemplateId, historyDirHandle]);

  const runGptAssist = useCallback(async () => {
    if (gptAssistBusy) return;
    if (!proxyUrl.trim()) {
      setShowSettings(true);
      return;
    }

    const items = taskMode === "compare"
      ? comparePrompts.slice(0, compareCount).map((p, i) => {
          const key = ["a", "b", "c", "d"][i];
          return { key, prompt: p, clearedPrompt: clearPlaceholderValues(p) };
        })
      : [{ key: "single", prompt, clearedPrompt: clearPlaceholderValues(prompt) }];
    const targetItems = items.filter((item) => extractPlaceholderTokens(item.prompt).length > 0);
    if (!targetItems.length) {
      setHistoryFolderMsg(t("history.noPlaceholder"));
      return;
    }

    if (taskMode === "compare") {
      items.forEach((item, i) => compareEditors[i].setText(item.clearedPrompt, { record: false }));
    } else {
      promptEditor.setText(items[0].clearedPrompt, { record: false });
    }

    setGptAssistBusy(true);
    try {
      const rewritten = {};
      if (taskMode === "compare") {
        const activeIdx = typeof activePromptFieldRef.current === "number" ? activePromptFieldRef.current : 0;
        const sourceItem = targetItems.find((item) => item.key === ["a", "b", "c", "d"][activeIdx]) || targetItems[0];
        const sourceRewritten = await callTextAssistWithFallback(
          proxyUrl,
          sourceItem.clearedPrompt,
          uploadedImage,
          gptAssistPrompt,
          {
            apiKeys,
            sendPromptText: gptAssistSendPromptText,
            sendPromptImage: gptAssistSendPromptImage,
          }
        );
        const syncedReplacements = extractPlaceholderTokens(sourceRewritten);
        items.forEach((item) => {
          rewritten[item.key] = applyPlaceholderReplacements(item.clearedPrompt, syncedReplacements);
        });
      } else {
        const item = targetItems[0];
        rewritten[item.key] = await callTextAssistWithFallback(
          proxyUrl,
          item.clearedPrompt,
          uploadedImage,
          gptAssistPrompt,
          {
            apiKeys,
            sendPromptText: gptAssistSendPromptText,
            sendPromptImage: gptAssistSendPromptImage,
          }
        );
      }

      if (taskMode === "compare") {
        items.forEach((item, i) => {
          if (typeof rewritten[item.key] === "string" && rewritten[item.key] !== comparePrompts[i]) {
            compareEditors[i].setText(rewritten[item.key], { record: false });
          }
        });
      } else if (typeof rewritten.single === "string" && rewritten.single !== prompt) {
        promptEditor.setText(rewritten.single, { record: false });
      }

      setHistoryFolderMsg(t("history.gptRewrote", { count: Object.keys(rewritten).length }));
    } catch (err) {
      if (!isAbortError(err)) {
        setHistoryFolderMsg(t("history.gptRewriteFailed", { error: localizeRuntimeMessage(err?.message || t("common.unknownError"), t) }));
      }
    } finally {
      setGptAssistBusy(false);
    }
  }, [gptAssistBusy, proxyUrl, taskMode, comparePrompts, compareCount, compareEditors, prompt, uploadedImage, gptAssistPrompt, gptAssistSendPromptImage, gptAssistSendPromptText, apiKeys, promptEditor, t]);

  // Agent 模式：按 skill 指令看图生成多条提示词，只写进 agentResults 供预览。
  const runAgentAssist = useCallback(async () => {
    if (agentBusy) return;
    if (!proxyUrl.trim()) {
      setShowSettings(true);
      return;
    }
    const count = normalizeAgentPromptCount(draftAgentPromptCount);
    setAgentBusy(true);
    setAgentMsg(t("gpt.agentRunning"));
    try {
      const prompts = await callAgentAssistWithFallback(proxyUrl, {
        skill: draftAgentSkill,
        count,
        imageBase64: uploadedImage || "",
        sendImage: draftAgentSendImage,
        apiKeys,
      });
      setAgentResults(prompts);
      setAgentMsg(t("gpt.agentDone", { count: prompts.length }));
    } catch (err) {
      if (!isAbortError(err)) {
        setAgentMsg(t("gpt.agentFailed", { error: localizeRuntimeMessage(err?.message || t("common.unknownError"), t) }));
      }
    } finally {
      setAgentBusy(false);
    }
  }, [agentBusy, proxyUrl, draftAgentSkill, draftAgentPromptCount, draftAgentSendImage, uploadedImage, apiKeys, t]);

  // 把生成结果灌进 compare 各槽，并切到 compare 模式；发送仍由用户手动触发。
  const fillCompareFromAgent = useCallback(() => {
    const values = agentResults.map((item) => (typeof item === "string" ? item.trim() : "")).filter(Boolean);
    if (!values.length) return;
    const nextCount = Math.max(2, Math.min(MAX_COMPARE_PROMPTS, values.length));
    // 与 compare 导航按钮一致：页面和模式一起切，否则从别的 tab 填完看不到结果。
    setActivePage("workspace");
    setTaskMode("compare");
    compareEditors.forEach((ed, i) => ed.resetText(values[i] ?? ""));
    setCompareCount(nextCount);
    setAgentMsg(t("gpt.agentFilled", { count: nextCount }));
    setHistoryFolderMsg(t("gpt.agentFilled", { count: nextCount }));
  }, [agentResults, compareEditors, t]);

  const clearAllStyleThemes = useCallback(() => {
    setStyleThemes(Array.from({ length: STYLE_THEME_SLOTS }, () => ""));
  }, []);

  const runStyleThemeAssist = useCallback(async () => {
    if (styleThemeAssistBusy) return;
    if (taskMode !== "style") return;
    if (!proxyUrl.trim()) {
      setShowSettings(true);
      return;
    }
    const seed = styleThemeSeedInput.trim();
    if (!seed) {
      setHistoryFolderMsg(t("history.enterThemeSeed"));
      return;
    }

    setStyleThemeAssistBusy(true);
    try {
      const generated = await callThemeAssistWithFallback(
        proxyUrl,
        seed,
        styleThemeAssistPrompt,
        { apiKeys }
      );
      if (!generated.length) {
        setHistoryFolderMsg(t("history.themeAssistInvalid"));
        return;
      }
      setStyleThemes((prev) => {
        const next = normalizeStyleThemes(prev);
        for (let index = 0; index < STYLE_THEME_SLOTS; index += 1) {
          next[index] = generated[index] || "";
        }
        return next;
      });
      setHistoryFolderMsg(t("history.generatedThemes", { count: Math.min(generated.length, STYLE_THEME_SLOTS) }));
    } catch (err) {
      if (!isAbortError(err)) {
        setHistoryFolderMsg(t("history.themeAssistFailed", { error: localizeRuntimeMessage(err?.message || t("common.unknownError"), t) }));
      }
    } finally {
      setStyleThemeAssistBusy(false);
    }
  }, [styleThemeAssistBusy, taskMode, proxyUrl, styleThemeSeedInput, styleThemeAssistPrompt, apiKeys, t]);

  const toggleModel = useCallback((id) => {
    setSelectedModels((prev) => {
      if (taskMode === "style") {
        return prev.includes(id) ? prev.filter((m) => m !== id) : [id];
      }
      return prev.includes(id)
        ? prev.filter((m) => m !== id)
        : prev.length >= 6
        ? prev
        : [...prev, id];
    });
  }, [taskMode]);

  useEffect(() => {
    if (taskMode !== "style") return;
    if (selectedModels.length <= 1) return;
    setSelectedModels((prev) => prev.slice(0, 1));
  }, [taskMode, selectedModels.length]);

  useEffect(() => {
    if (taskMode === "style") return;
    setShowInputImageModal(false);
    setShowInputImageEditor(false);
    setShowStyleReferenceModal(false);
  }, [taskMode]);

  const setModelCount = useCallback((id, value) => {
    const n = Math.max(1, Math.min(8, Number(value) || 1));
    setModelCounts((prev) => ({ ...prev, [id]: n }));
    setLastEditedCount(n);
  }, []);

  const syncSelectedCounts = useCallback(() => {
    if (!selectedModels.length) return;
    const targetCount = Math.max(1, Math.min(8, Number(lastEditedCount) || 1));
    setModelCounts((prev) => {
      const next = { ...prev };
      selectedModels.forEach((id) => {
        next[id] = targetCount;
      });
      return next;
    });
  }, [selectedModels, lastEditedCount]);

  const handleFileChange = useCallback(async (e) => {
    const files = Array.from(e.target.files || []).slice(0, MAX_INPUT_IMAGES_PER_BATCH);
    if (!files.length) return;
    const encoded = await Promise.all(files.map((file) => fileToBase64(file)));
    const safeEncoded = encoded.filter((item) => typeof item === "string" && item.startsWith("data:image/"));
    if (!safeEncoded.length) return;
    setUploadedInputImages(safeEncoded);
    setUploadedImage(safeEncoded[0]);
    setUploadedPreview(safeEncoded[0]);
    if (fileRef.current) fileRef.current.value = "";
  }, []);

  const removeImage = useCallback(() => {
    setUploadedInputImages([]);
    setUploadedImage(null);
    setUploadedPreview(null);
    if (fileRef.current) fileRef.current.value = "";
  }, []);

  const inputImageList = useMemo(() => {
    const list = Array.isArray(uploadedInputImages)
      ? uploadedInputImages.filter((item) => typeof item === "string" && item)
      : [];
    if (list.length) return list.slice(0, MAX_INPUT_IMAGES_PER_BATCH);
    if (typeof uploadedImage === "string" && uploadedImage) return [uploadedImage];
    return [];
  }, [uploadedInputImages, uploadedImage]);

  const openInputImageEditor = useCallback((index = 0) => {
    if (!inputImageList.length) return;
    const safeIndex = Math.max(0, Math.min(inputImageList.length - 1, Number(index) || 0));
    setInputImageEditorIndex(safeIndex);
    setShowInputImageEditor(true);
  }, [inputImageList]);

  const styleImageList = useMemo(
    () =>
      (Array.isArray(styleReferenceImages) ? styleReferenceImages : [])
        .map((item) => (typeof item === "string" ? item : ""))
        .filter(Boolean)
        .slice(0, MAX_STYLE_REFERENCE_IMAGES),
    [styleReferenceImages]
  );

  const appendInputImageFiles = useCallback(async (files) => {
    const incoming = Array.isArray(files) ? files : [];
    if (!incoming.length) return;
    const encoded = await Promise.all(incoming.slice(0, MAX_INPUT_IMAGES_PER_BATCH).map((file) => fileToBase64(file)));
    const safeEncoded = encoded.filter((item) => typeof item === "string" && item.startsWith("data:image/"));
    if (!safeEncoded.length) return;
    const base = (Array.isArray(uploadedInputImages) ? uploadedInputImages : [])
      .filter((item) => typeof item === "string" && item);
    const next = [...base, ...safeEncoded].slice(0, MAX_INPUT_IMAGES_PER_BATCH);
    setUploadedInputImages(next);
    setUploadedImage(next[0] || null);
    setUploadedPreview(next[0] || null);
    if (fileRef.current) fileRef.current.value = "";
  }, [uploadedInputImages]);

  const removeInputImageAt = useCallback((index = 0) => {
    const base = (Array.isArray(uploadedInputImages) ? uploadedInputImages : [])
      .filter((item) => typeof item === "string" && item);
    if (!base.length) {
      setUploadedInputImages([]);
      setUploadedImage(null);
      setUploadedPreview(null);
      if (fileRef.current) fileRef.current.value = "";
      return;
    }
    const safeIndex = Math.max(0, Math.min(base.length - 1, Number(index) || 0));
    const next = base.filter((_, idx) => idx !== safeIndex);
    setUploadedInputImages(next);
    setUploadedImage(next[0] || null);
    setUploadedPreview(next[0] || null);
    if (fileRef.current) fileRef.current.value = "";
  }, [uploadedInputImages]);

  const confirmInputImageEditor = useCallback((nextImages) => {
    const safeImages = (Array.isArray(nextImages) ? nextImages : [])
      .filter((item) => typeof item === "string" && item.startsWith("data:image/"))
      .slice(0, MAX_INPUT_IMAGES_PER_BATCH);
    setUploadedInputImages(safeImages);
    setUploadedImage(safeImages[0] || null);
    setUploadedPreview(safeImages[0] || null);
    setShowInputImageEditor(false);
    if (fileRef.current) fileRef.current.value = "";
  }, []);

  const appendStyleReferenceFiles = useCallback(async (files) => {
    const incoming = Array.isArray(files) ? files : [];
    if (!incoming.length) return;
    const remaining = Math.max(0, MAX_STYLE_REFERENCE_IMAGES - styleImageList.length);
    if (!remaining) return;
    const picked = incoming.slice(0, remaining);
    const encoded = await Promise.all(picked.map((file) => fileToBase64(file)));
    const safeEncoded = encoded.filter((item) => typeof item === "string" && item.startsWith("data:image/"));
    if (!safeEncoded.length) return;
    setStyleReferenceImages((prev) => {
      const base = (Array.isArray(prev) ? prev : [])
        .map((item) => (typeof item === "string" ? item : ""))
        .filter(Boolean);
      return [...base, ...safeEncoded].slice(0, MAX_STYLE_REFERENCE_IMAGES);
    });
  }, [styleImageList.length]);

  const removeStyleReferenceAt = useCallback((index) => {
    setStyleReferenceImages((prev) => prev.filter((_, idx) => idx !== index));
  }, []);

  const updateStyleTheme = useCallback((index, value) => {
    setStyleThemes((prev) => {
      const next = normalizeStyleThemes(prev);
      next[index] = typeof value === "string" ? value : String(value ?? "");
      return next;
    });
  }, []);

  const updateComparePrompt = useCallback((index, value) => {
    const nextValue = typeof value === "string" ? value : String(value ?? "");
    const prevTokens = extractPlaceholderTokens(comparePrompts[index] || "");
    const nextTokens = extractPlaceholderTokens(nextValue);
    compareEditors[index].setText(nextValue);
    const changed = prevTokens.length !== nextTokens.length || prevTokens.some((v, i) => v !== nextTokens[i]);
    if (changed) {
      for (let i = 0; i < compareCount; i++) {
        if (i === index) continue;
        const synced = applyPlaceholderReplacements(comparePrompts[i] || "", nextTokens);
        if (synced !== comparePrompts[i]) compareEditors[i].setText(synced, { record: false });
      }
    }
  }, [compareEditors, comparePrompts, compareCount]);

  const [comparePasteMsg, setComparePasteMsg] = useState("");
  const pasteComparePromptsJson = useCallback(async () => {
    let raw = "";
    try {
      raw = await navigator.clipboard.readText();
    } catch {
      setComparePasteMsg(t("workspace.pasteClipboardFail"));
      return;
    }
    let list = null;
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) list = parsed;
      else if (parsed && Array.isArray(parsed.prompts)) list = parsed.prompts;
    } catch {
      /* fallthrough to invalid */
    }
    if (!list) {
      setComparePasteMsg(t("workspace.pasteInvalid"));
      return;
    }
    const values = list.slice(0, MAX_COMPARE_PROMPTS).map((v) => (typeof v === "string" ? v : String(v ?? "")));
    const nextCount = Math.max(2, Math.min(MAX_COMPARE_PROMPTS, values.length));
    compareEditors.forEach((ed, i) => ed.resetText(values[i] ?? ""));
    setCompareCount(nextCount);
    setComparePasteMsg(t("workspace.pasteApplied", { count: nextCount }));
  }, [compareEditors, t]);

  useEffect(() => {
    if (!comparePasteMsg) return undefined;
    const timer = setTimeout(() => setComparePasteMsg(""), 2600);
    return () => clearTimeout(timer);
  }, [comparePasteMsg]);

  const selectedImageKeys = useMemo(
    () => new Set(selectedAtlasItems.map((item) => item.key)),
    [selectedAtlasItems]
  );

  const toggleImageSelection = useCallback((payload) => {
    if (!payload?.key) return;
    setAtlasThumbnail(null);
    setSelectedAtlasItems((prev) => {
      const existing = prev.find((item) => item.key === payload.key);
      if (existing) {
        return prev.filter((item) => item.key !== payload.key);
      }
      if (prev.length >= MAX_ATLAS_SELECTED_IMAGES) {
        setShowSelectionLimitModal(true);
        return prev;
      }
      return [
        ...prev,
        {
          ...payload,
          selectedAt: Date.now(),
        },
      ];
    });
  }, []);

  const runResultImageAction = useCallback(async (payload, mode = "replace") => {
    const key = payload?.key;
    const turnId = payload?.turnId;
    const modelId = payload?.modelId;
    const promptKey = payload?.promptKey || "single";
    const imageIndex = Math.max(1, Number(payload?.index) || 1);
    if (!key || !turnId || !modelId) return;

    const targetTurn = turns.find((item) => item.id === turnId);
    if (!targetTurn) {
      setHistoryFolderMsg(t("history.retryTurnNotFound"));
      return;
    }
    const targetResult = (targetTurn.results || []).find((result) => isSameResultTask(result, modelId, promptKey));
    if (!targetResult) {
      setHistoryFolderMsg(t("history.retryResultNotFound"));
      return;
    }
    const model = IMAGE_MODELS.find((item) => item.id === modelId);
    if (!model) {
      setHistoryFolderMsg(t("history.retryModelMissing"));
      return;
    }

    const promptVariants = getTurnPromptVariants(targetTurn);
    const matchedVariant = promptVariants.find((item) => item.key === promptKey) || promptVariants[0];
    const promptText =
      typeof targetResult.promptText === "string"
        ? targetResult.promptText
        : matchedVariant?.prompt || targetTurn.prompt || "";
    const turnImageInputs = normalizeImageInputs(targetTurn.referenceImage, targetTurn.styleReferenceImages);
    const replaceAt = imageIndex - 1;
    const taskKey = buildTurnTaskKey(turnId, modelId, promptKey);
    const busyKeys = [taskKey, key].filter(Boolean);

    setRetryingImageKeys((prev) => {
      const next = new Set(prev);
      busyKeys.forEach((item) => next.add(item));
      return next;
    });

    setTurns((prev) =>
      prev.map((turn) =>
        turn.id !== turnId
          ? turn
          : {
              ...turn,
              folderSyncedAt: null,
              results: (turn.results || []).map((result) =>
                isSameResultTask(result, modelId, promptKey)
                  ? {
                      ...result,
                      status: "loading",
                      error: null,
                      requestedCount:
                        mode === "append"
                          ? Math.max(1, Number(result.requestedCount || 1)) + 1
                          : result.requestedCount,
                    }
                  : result
              ),
            }
      )
    );

    try {
      const effectiveKeys = mergeApiKeys(targetTurn.apiKeys, apiKeys);
      // 首选平台在前，其余为回退候选（默认回退 Comet）；首选报错时自动降级重试。
      const candidatePlatforms = getModelPlatformCandidates(model, effectiveKeys, targetTurn.groupPlatforms || groupPlatforms);
      let nextImage = null;
      let usedPlatform = candidatePlatforms[0] || null;
      let attemptErr = null;
      for (const platform of candidatePlatforms) {
        try {
          const requestConfig = getApiConfigForPlatform(platform, effectiveKeys);
          const generated = await generateImage(targetTurn.proxyUrl || proxyUrl, model, promptText, targetTurn.referenceImage, {
            count: 1,
            ...requestConfig,
            aspectRatio: normalizeAspectRatio(targetTurn.aspectRatio ?? targetTurn.geminiAspectRatio ?? aspectRatio),
            imageInputs: turnImageInputs,
            promptExtend: targetTurn.qwenPromptExtend !== false,
            promptExtendMode: targetTurn.qwenPromptExtendMode,
          });
          nextImage = Array.isArray(generated) && generated.length ? generated[0] : null;
          if (nextImage) {
            usedPlatform = platform;
            break;
          }
          attemptErr = new Error("No images returned");
        } catch (err) {
          attemptErr = err;
        }
      }
      if (!nextImage) throw attemptErr || new Error("No images returned");

      setTurns((prev) =>
        prev.map((turn) =>
          turn.id !== turnId
            ? turn
            : {
                ...turn,
                folderSyncedAt: null,
                results: (turn.results || []).map((result) => {
                  if (!isSameResultTask(result, modelId, promptKey)) return result;
                  const baseImages = Array.isArray(result.images) ? [...result.images] : [];
                  if (mode === "append") {
                    baseImages.push(nextImage);
                  } else if (replaceAt >= 0 && replaceAt < baseImages.length) {
                    baseImages[replaceAt] = nextImage;
                  } else {
                    baseImages.splice(0, baseImages.length, nextImage);
                  }
                  return {
                    ...result,
                    status: "success",
                    error: null,
                    apiPlatform: usedPlatform,
                    generatedAt: Date.now(),
                    images: baseImages,
                  };
                }),
              }
        )
      );
      if (mode === "replace" && key) {
        setSelectedAtlasItems((prev) =>
          prev.map((item) => (item.key === key ? { ...item, image: nextImage } : item))
        );
      }
      setAtlasThumbnail(null);
      setHistoryFolderMsg(mode === "append" ? t("history.appendedOne") : t("history.replacedOne"));
    } catch (err) {
      const message = err?.message || "未知错误";
      setTurns((prev) =>
        prev.map((turn) =>
          turn.id !== turnId
            ? turn
            : {
                ...turn,
                folderSyncedAt: null,
                results: (turn.results || []).map((result) => {
                  if (!isSameResultTask(result, modelId, promptKey)) return result;
                  const hasImages = Array.isArray(result.images) && result.images.length > 0;
                  return hasImages
                    ? {
                        ...result,
                        status: "success",
                      }
                    : {
                        ...result,
                        status: "error",
                        error: message,
                      };
                }),
              }
        )
      );
      setHistoryFolderMsg(t("history.retryFailed", { error: localizeRuntimeMessage(message, t) }));
    } finally {
      setRetryingImageKeys((prev) => {
        const next = new Set(prev);
        busyKeys.forEach((item) => next.delete(item));
        return next;
      });
    }
  }, [turns, proxyUrl, apiKeys, groupPlatforms, aspectRatio, t]);

  const retryImage = useCallback((payload) => runResultImageAction(payload, "replace"), [runResultImageAction]);
  const appendResultImage = useCallback((payload) => runResultImageAction(payload, "append"), [runResultImageAction]);

  const runSplitForImage = useCallback(async (payload, options = {}) => {
    const openModal = options.openModal !== false;
    const defaultRenderMode = normalizeSplitRenderMode(options.renderMode);
    const defaultShapeMode = normalizeSplitShapeMode(options.shapeMode);
    const defaultGroupMode = normalizeSplitGroupMode(options.groupMode);
    const defaultEnhance = options.enhance !== false;
    const defaultUseRemoved = options.useRemovedSource === true;
    const resetUndo = options.resetUndo !== false;
    const imageKey = payload?.key || `split-${Date.now()}`;
    const rawImage = payload?.image;
    if (!rawImage) return;
    if (openModal) setShowSplitModal(true);
    setSplitRenderMode(defaultRenderMode);
    setSplitShapeMode(defaultShapeMode);
    setSplitGroupMode(defaultGroupMode);
    setSplitEnhanceEnabled(defaultEnhance);
    setSplitUseRemovedSource(defaultUseRemoved);
    setSplitBusy(true);
    setSplitExporting(false);
    setSplitEnhancing(defaultEnhance);
    setSplitSelectedItemIds(new Set());
    if (resetUndo) setSplitUndoStack([]);
    setSplitStatusTone("info");
    setSplitStatusText(t("split.detecting"));
    setSplitTiming({ splitMs: null, clusterMs: null });
    setSplitContext((prev) => ({
      ...prev,
      ...payload,
      key: imageKey,
      image: rawImage,
      originalImage: "",
      removedImage: "",
      removedBaseImage: "",
      removedEnhancedImage: "",
      processBaseImage: "",
      processImage: "",
      clusterProcessImage: "",
      absorbedProcessImage: "",
      baseItems: [],
      items: [],
      clusterStageItems: [],
      absorbedStageItems: [],
      sourceImage: "",
      width: 0,
      height: 0,
    }));
    setSplittingImageKeys((prev) => {
      const next = new Set(prev);
      next.add(imageKey);
      return next;
    });
    try {
      const normalized = await resolveSplitSourceDataUrl(rawImage, { apiBaseUrl, proxyUrl });
      if (!normalized || /^https?:\/\//i.test(normalized)) {
        throw new Error(t("errors.failedToFetch"));
      }
      const splitStartedAt = Date.now();
      const originalSplit = await splitImageBySubjects(normalized);
      let splitResult = originalSplit;
      if (defaultUseRemoved) {
        splitResult = await splitImageBySubjects(originalSplit.removedImage);
      }
      const splitMs = Date.now() - splitStartedAt;
      const splitTarget = defaultUseRemoved ? originalSplit.removedImage : normalized;
      const nextBackgroundColor = originalSplit.backgroundColor || DEFAULT_SPLIT_BG_COLOR;
      setSplitBackgroundColor(nextBackgroundColor);
      const baseItems = splitResult.items.map((item, index) => ({ ...item, index: index + 1 }));
      let clusterMs = null;
      let groupedItems = baseItems;
      let clusterStageItems = [];
      let absorbedStageItems = [];
      if (defaultGroupMode === "cluster") {
        const clusterStartedAt = Date.now();
        const clusteredResult = await buildClusteredSplitItems(baseItems, {
          width: splitResult.width,
          height: splitResult.height,
          maxCount: MAX_CLUSTERED_SPLIT_ITEMS,
          includeStages: true,
        });
        groupedItems = clusteredResult.items || [];
        clusterStageItems = clusteredResult.clusterStageItems || [];
        absorbedStageItems = clusteredResult.absorbedStageItems || groupedItems;
        clusterMs = Date.now() - clusterStartedAt;
      }
      setSplitTiming({ splitMs, clusterMs });
      const preparedItems = await buildSplitItemDisplayList(
        groupedItems.map((item, index) => ({ ...item, index: index + 1 })),
        {
          renderMode: defaultRenderMode,
          shapeMode: defaultShapeMode,
          backgroundColor: nextBackgroundColor,
          enhance: defaultEnhance,
        }
      );
      const removedDisplay = await buildRemovedDisplayImage(originalSplit.removedImage, {
        enhance: defaultEnhance,
        cachedEnhanced: "",
      });
      setSplitContext((prev) => ({
        ...prev,
        ...payload,
        key: imageKey,
        image: splitTarget,
        originalImage: normalized,
        sourceImage: splitResult.sourceImage,
        processBaseImage: splitResult.processImage || splitResult.sourceImage,
        processImage: splitResult.processImage || splitResult.sourceImage,
        clusterProcessImage: "",
        absorbedProcessImage: "",
        removedBaseImage: originalSplit.removedImage,
        removedEnhancedImage: removedDisplay.enhancedImage,
        removedImage: removedDisplay.image,
        baseItems,
        items: preparedItems,
        clusterStageItems,
        absorbedStageItems,
        width: splitResult.width,
        height: splitResult.height,
      }));
      if (preparedItems.length) {
        setSplitStatusTone("info");
        if (defaultGroupMode === "cluster") {
          setSplitStatusText(t("split.clustered", { count: preparedItems.length, sourceCount: baseItems.length }));
        } else {
          setSplitStatusText(
            defaultEnhance
              ? t("split.enhanced", { count: preparedItems.length })
              : t("split.count", { count: preparedItems.length })
          );
        }
      } else {
        setSplitStatusTone("info");
        setSplitStatusText(t("split.noSubjects"));
      }
      setSplitHistoryAutoSaveNonce((prev) => prev + 1);
    } catch (err) {
      setSplitStatusTone("error");
      setSplitStatusText(
        t("split.loadFailed", {
          error: localizeRuntimeMessage(err?.message || t("common.unknownError"), t),
        })
      );
      setSplitContext((prev) => ({
        ...prev,
        ...payload,
        key: imageKey,
        image: rawImage,
        originalImage: "",
        sourceImage: "",
        processBaseImage: "",
        processImage: "",
        clusterProcessImage: "",
        absorbedProcessImage: "",
        removedImage: "",
        removedBaseImage: "",
        removedEnhancedImage: "",
        baseItems: [],
        items: [],
        clusterStageItems: [],
        absorbedStageItems: [],
      }));
    } finally {
      setSplitBusy(false);
      setSplitEnhancing(false);
      setSplittingImageKeys((prev) => {
        const next = new Set(prev);
        next.delete(imageKey);
        return next;
      });
    }
  }, [apiBaseUrl, proxyUrl, t]);

  useEffect(() => {
    const sourceImage = splitContext.sourceImage;
    const processBaseImage = splitContext.processBaseImage || splitContext.processImage || sourceImage;
    if (!sourceImage && !processBaseImage) return;
    let cancelled = false;
    (async () => {
      try {
        let nextClusterProcessImage = "";
        let nextAbsorbedProcessImage = "";
        let nextProcessImage = "";
        if (splitGroupMode === "cluster") {
          const clusterStageItems = Array.isArray(splitContext.clusterStageItems) && splitContext.clusterStageItems.length
            ? splitContext.clusterStageItems
            : splitContext.items;
          const absorbedStageItems = Array.isArray(splitContext.absorbedStageItems) && splitContext.absorbedStageItems.length
            ? splitContext.absorbedStageItems
            : splitContext.items;
          nextClusterProcessImage = await buildClusterProcessPreview(sourceImage, processBaseImage, clusterStageItems, {
            width: splitContext.width,
            height: splitContext.height,
          });
          nextAbsorbedProcessImage = await buildClusterProcessPreview(sourceImage, processBaseImage, absorbedStageItems, {
            width: splitContext.width,
            height: splitContext.height,
            strokeStyle: "rgba(250,204,21,0.98)",
          });
          nextProcessImage = nextAbsorbedProcessImage || nextClusterProcessImage;
        } else {
          nextProcessImage = await buildSplitProcessPreviewForShape(
            sourceImage,
            processBaseImage,
            splitContext.items,
            splitShapeMode
          );
        }
        if (cancelled || !nextProcessImage) return;
        setSplitContext((prev) => {
          if (prev.sourceImage !== sourceImage) return prev;
          if ((prev.processBaseImage || prev.processImage || prev.sourceImage) !== processBaseImage) return prev;
          if (
            prev.processImage === nextProcessImage &&
            prev.clusterProcessImage === nextClusterProcessImage &&
            prev.absorbedProcessImage === nextAbsorbedProcessImage
          ) return prev;
          return {
            ...prev,
            processImage: nextProcessImage,
            clusterProcessImage: nextClusterProcessImage,
            absorbedProcessImage: nextAbsorbedProcessImage,
          };
        });
      } catch {
        // Keep the last preview if regenerating the process image fails.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    splitContext.absorbedStageItems,
    splitContext.clusterStageItems,
    splitContext.height,
    splitContext.items,
    splitContext.processBaseImage,
    splitContext.sourceImage,
    splitContext.width,
    splitGroupMode,
    splitShapeMode,
  ]);

  const openSplitModalForImage = useCallback((payload) => {
    runSplitForImage(payload, {
      openModal: true,
      renderMode: DEFAULT_SPLIT_RENDER_MODE,
      shapeMode: DEFAULT_SPLIT_SHAPE_MODE,
      groupMode: splitGroupMode,
      enhance: true,
      useRemovedSource: false,
      resetUndo: true,
    });
  }, [runSplitForImage, splitGroupMode]);

  const openSplitFromViewer = useCallback((outputSrc) => {
    if (!outputSrc) return;
    setSplitFromViewer(true);
    openSplitModalForImage({
      key: `viewer-split-${Date.now()}`,
      image: outputSrc,
      fileStem: "viewer-image",
      turnId: "",
      turnSeq: 0,
      modelId: "",
      modelName: "",
      promptKey: "single",
      promptText: "",
      theme: "",
      index: 1,
    });
  }, [openSplitModalForImage]);

  const openSplitModalForCanvasNode = useCallback((node) => {
    if (!node?.image) return;
    openSplitModalForImage({
      key: node.id || `canvas-split-${Date.now()}`,
      image: node.image,
      fileStem: safeName(node.title || "canvas-image"),
      turnId: node.turnId || "",
      turnSeq: Number(node.turnSeq) || 0,
      modelId: node.modelId || "",
      modelName: node.modelName || "",
      promptKey: "single",
      promptText: node.promptText || "",
      theme: node.sourceLabel || "",
      index: 1,
    });
  }, [openSplitModalForImage]);

  const reSplitCurrentImage = useCallback(() => {
    const source = splitContext.originalImage || splitContext.sourceImage || splitContext.image;
    if (!source) return;
    runSplitForImage(
      {
        ...splitContext,
        image: source,
        key: splitContext.key || `split-${Date.now()}`,
      },
      {
        openModal: false,
        renderMode: splitRenderMode,
        shapeMode: splitShapeMode,
        groupMode: splitGroupMode,
        enhance: splitEnhanceEnabled,
        useRemovedSource: splitUseRemovedSource,
        resetUndo: true,
      }
    );
  }, [splitContext, runSplitForImage, splitRenderMode, splitShapeMode, splitGroupMode, splitEnhanceEnabled, splitUseRemovedSource]);

  const uploadSplitImageFromModal = useCallback(async (imageDataUrl, file) => {
    if (typeof imageDataUrl !== "string" || !imageDataUrl.startsWith("data:image/")) return;
    const fallbackStem = typeof file?.name === "string" && file.name.trim()
      ? safeName(file.name.replace(/\.[^.]+$/, ""))
      : `upload_${Date.now()}`;
    await runSplitForImage(
      {
        key: `split-upload-${Date.now()}`,
        image: imageDataUrl,
        fileStem: fallbackStem,
        turnId: "",
        turnSeq: 0,
        modelId: "",
        modelName: "",
        promptKey: "single",
        promptText: "",
        theme: "",
        index: 1,
      },
      {
        openModal: activePage !== "split",
        renderMode: splitRenderMode,
        shapeMode: splitShapeMode,
        groupMode: splitGroupMode,
        enhance: splitEnhanceEnabled,
        useRemovedSource: splitUseRemovedSource,
        resetUndo: true,
      }
    );
  }, [activePage, runSplitForImage, splitRenderMode, splitShapeMode, splitGroupMode, splitEnhanceEnabled, splitUseRemovedSource]);

  const toggleSplitSourceMode = useCallback((useRemovedSource) => {
    const nextUseRemoved = useRemovedSource === true;
    if (nextUseRemoved === splitUseRemovedSource) return;
    const source = splitContext.originalImage || splitContext.sourceImage || splitContext.image;
    if (!source) return;
    runSplitForImage(
      {
        ...splitContext,
        image: splitContext.originalImage || source,
        key: splitContext.key || `split-${Date.now()}`,
      },
      {
        openModal: false,
        renderMode: splitRenderMode,
        shapeMode: splitShapeMode,
        groupMode: splitGroupMode,
        enhance: splitEnhanceEnabled,
        useRemovedSource: nextUseRemoved,
        resetUndo: true,
      }
    );
  }, [splitUseRemovedSource, splitContext, runSplitForImage, splitRenderMode, splitShapeMode, splitGroupMode, splitEnhanceEnabled]);

  const setSplitGroupModeMode = useCallback(async (mode) => {
    const nextMode = normalizeSplitGroupMode(mode);
    if (nextMode === splitGroupMode) return;
    const baseItems = Array.isArray(splitContext.baseItems) && splitContext.baseItems.length
      ? splitContext.baseItems
      : Array.isArray(splitContext.items)
        ? splitContext.items
        : [];
    setSplitGroupMode(nextMode);
    setSplitSelectedItemIds(new Set());
    setSplitUndoStack([]);
    if (!baseItems.length) return;
    setSplitBusy(true);
    setSplitEnhancing(splitEnhanceEnabled);
    setSplitStatusTone("info");
    setSplitStatusText(nextMode === "cluster" ? t("split.clustering") : t("split.detecting"));
    try {
      let clusterMs = null;
      let groupedItems = baseItems.map((item, index) => ({ ...item, index: index + 1 }));
      let clusterStageItems = [];
      let absorbedStageItems = [];
      if (nextMode === "cluster") {
        const clusterStartedAt = Date.now();
        const clusteredResult = await buildClusteredSplitItems(baseItems, {
          width: splitContext.width,
          height: splitContext.height,
          maxCount: MAX_CLUSTERED_SPLIT_ITEMS,
          includeStages: true,
        });
        groupedItems = clusteredResult.items || [];
        clusterStageItems = clusteredResult.clusterStageItems || [];
        absorbedStageItems = clusteredResult.absorbedStageItems || groupedItems;
        clusterMs = Date.now() - clusterStartedAt;
      }
      const nextItems = await buildSplitItemDisplayList(groupedItems, {
        renderMode: splitRenderMode,
        shapeMode: splitShapeMode,
        backgroundColor: splitBackgroundColor,
        enhance: splitEnhanceEnabled,
      });
      setSplitContext((prev) => ({
        ...prev,
        items: nextItems,
        clusterProcessImage: "",
        absorbedProcessImage: "",
        clusterStageItems,
        absorbedStageItems,
      }));
      setSplitTiming((prev) => ({ ...prev, clusterMs: nextMode === "cluster" ? clusterMs : null }));
      setSplitStatusTone("info");
      setSplitStatusText(
        nextMode === "cluster"
          ? t("split.clustered", { count: nextItems.length, sourceCount: baseItems.length })
          : t("split.count", { count: nextItems.length })
      );
      setSplitHistoryAutoSaveNonce((prev) => prev + 1);
    } catch (err) {
      setSplitStatusTone("error");
      setSplitStatusText(
        t("split.loadFailed", {
          error: localizeRuntimeMessage(err?.message || t("common.unknownError"), t),
        })
      );
      setSplitGroupMode(splitGroupMode);
    } finally {
      setSplitBusy(false);
      setSplitEnhancing(false);
    }
  }, [splitGroupMode, splitContext.baseItems, splitContext.height, splitContext.items, splitContext.width, splitRenderMode, splitShapeMode, splitBackgroundColor, splitEnhanceEnabled, t]);

  const setSplitRenderModeMode = useCallback(async (mode) => {
    const nextMode = normalizeSplitRenderMode(mode);
    if (nextMode === splitRenderMode) return;
    setSplitRenderMode(nextMode);
    const items = Array.isArray(splitContext.items) ? splitContext.items : [];
    if (!items.length) return;
    setSplitBusy(true);
    try {
      const nextItems = await buildSplitItemDisplayList(items, {
        renderMode: nextMode,
        shapeMode: splitShapeMode,
        backgroundColor: splitBackgroundColor,
        enhance: splitEnhanceEnabled,
      });
      setSplitContext((prev) => ({
        ...prev,
        items: nextItems,
      }));
    } catch (err) {
      setSplitStatusTone("error");
      setSplitStatusText(
        t("split.loadFailed", {
          error: localizeRuntimeMessage(err?.message || t("common.unknownError"), t),
        })
      );
    } finally {
      setSplitBusy(false);
    }
  }, [splitRenderMode, splitContext.items, splitShapeMode, splitBackgroundColor, splitEnhanceEnabled, t]);

  const setSplitShapeModeMode = useCallback(async (mode) => {
    const nextMode = normalizeSplitShapeMode(mode);
    if (nextMode === splitShapeMode) return;
    setSplitShapeMode(nextMode);
    const items = Array.isArray(splitContext.items) ? splitContext.items : [];
    if (!items.length) return;
    setSplitBusy(true);
    try {
      const nextItems = await buildSplitItemDisplayList(items, {
        renderMode: splitRenderMode,
        shapeMode: nextMode,
        backgroundColor: splitBackgroundColor,
        enhance: splitEnhanceEnabled,
      });
      setSplitContext((prev) => ({
        ...prev,
        items: nextItems,
      }));
    } catch (err) {
      setSplitStatusTone("error");
      setSplitStatusText(
        t("split.loadFailed", {
          error: localizeRuntimeMessage(err?.message || t("common.unknownError"), t),
        })
      );
    } finally {
      setSplitBusy(false);
    }
  }, [splitShapeMode, splitContext.items, splitRenderMode, splitBackgroundColor, splitEnhanceEnabled, t]);

  const toggleSplitItemSelected = useCallback((itemId) => {
    if (!itemId) return;
    setSplitSelectedItemIds((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) {
        next.delete(itemId);
      } else {
        next.add(itemId);
      }
      return next;
    });
  }, []);

  const mergeSelectedSplitItems = useCallback(async () => {
    const items = Array.isArray(splitContext.items) ? splitContext.items : [];
    if (!items.length) return;
    const selected = items
      .map((item, idx) => ({ item, idx }))
      .filter(({ item }) => splitSelectedItemIds.has(item.id));
    if (selected.length < 2) {
      setSplitStatusTone("error");
      setSplitStatusText(t("split.mergeNeedTwo"));
      return;
    }
    setSplitBusy(true);
    try {
      const pickedItems = selected.map(({ item }) => item);
      let minX = Number.POSITIVE_INFINITY;
      let minY = Number.POSITIVE_INFINITY;
      let maxX = Number.NEGATIVE_INFINITY;
      let maxY = Number.NEGATIVE_INFINITY;
      let areaSum = 0;
      for (let i = 0; i < pickedItems.length; i += 1) {
        const item = pickedItems[i];
        const x = Number(item.x) || 0;
        const y = Number(item.y) || 0;
        const { baseWidth, baseHeight } = getSplitItemBaseSize(item);
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x + baseWidth);
        maxY = Math.max(maxY, y + baseHeight);
        areaSum += Number(item.area) || 0;
      }
      if (!Number.isFinite(minX) || !Number.isFinite(minY) || !Number.isFinite(maxX) || !Number.isFinite(maxY)) {
        throw new Error("Invalid merge bounds");
      }
      const mergedBounds = {
        x: Math.max(0, Math.floor(minX)),
        y: Math.max(0, Math.floor(minY)),
      };
      mergedBounds.width = Math.max(1, Math.ceil(maxX) - mergedBounds.x);
      mergedBounds.height = Math.max(1, Math.ceil(maxY) - mergedBounds.y);
      const [rectImage, edgeImage, polygonImage] = await Promise.all([
        composeMergedSplitField(pickedItems, "rect", mergedBounds),
        composeMergedSplitField(pickedItems, "edge", mergedBounds),
        composeMergedSplitField(pickedItems, "polygon", mergedBounds),
      ]);
      const mergedId = `subject-merge-${Date.now()}`;
      const mergedRaw = {
        id: mergedId,
        index: 1,
        x: mergedBounds.x,
        y: mergedBounds.y,
        width: mergedBounds.width,
        height: mergedBounds.height,
        baseWidth: mergedBounds.width,
        baseHeight: mergedBounds.height,
        area: areaSum || mergedBounds.width * mergedBounds.height,
        rectImage: rectImage || edgeImage || polygonImage,
        edgeImage: edgeImage || polygonImage || rectImage,
        polygonImage: polygonImage || edgeImage || rectImage,
        transparentImage: edgeImage || polygonImage || rectImage,
        enhancedRectImage: "",
        enhancedRectWidth: 0,
        enhancedRectHeight: 0,
        enhancedEdgeImage: "",
        enhancedEdgeWidth: 0,
        enhancedEdgeHeight: 0,
        enhancedPolygonImage: "",
        enhancedPolygonWidth: 0,
        enhancedPolygonHeight: 0,
        paintedRectImage: "",
        paintedEdgeImage: "",
        paintedPolygonImage: "",
        paintedEnhancedRectImage: "",
        paintedEnhancedEdgeImage: "",
        paintedEnhancedPolygonImage: "",
        paintedBackgroundColor: "",
        image: edgeImage || polygonImage || rectImage,
      };
      const selectedIdSet = new Set(pickedItems.map((item) => item.id));
      const firstIndex = Math.min(...selected.map((entry) => entry.idx));
      const remaining = items.filter((item) => !selectedIdSet.has(item.id));
      remaining.splice(firstIndex, 0, mergedRaw);
      const nextItems = await buildSplitItemDisplayList(
        remaining.map((item, index) => ({ ...item, index: index + 1 })),
        {
          renderMode: splitRenderMode,
          shapeMode: splitShapeMode,
          backgroundColor: splitBackgroundColor,
          enhance: splitEnhanceEnabled,
        }
      );
      setSplitContext((prev) => ({
        ...prev,
        items: nextItems,
      }));
      setSplitSelectedItemIds(new Set([mergedId]));
      setSplitStatusTone("info");
      setSplitStatusText(t("split.merged", { count: selected.length }));
    } catch (err) {
      setSplitStatusTone("error");
      setSplitStatusText(
        t("split.loadFailed", {
          error: localizeRuntimeMessage(err?.message || t("common.unknownError"), t),
        })
      );
    } finally {
      setSplitBusy(false);
    }
  }, [splitContext.items, splitSelectedItemIds, splitRenderMode, splitShapeMode, splitBackgroundColor, splitEnhanceEnabled, t]);

  const deleteSplitItem = useCallback((itemId) => {
    if (!itemId) return;
    setSplitSelectedItemIds((prev) => {
      if (!prev.has(itemId)) return prev;
      const next = new Set(prev);
      next.delete(itemId);
      return next;
    });
    setSplitContext((prev) => {
      const items = Array.isArray(prev.items) ? prev.items : [];
      const index = items.findIndex((item) => item.id === itemId);
      if (index < 0) return prev;
      const removed = items[index];
      setSplitUndoStack((stack) => {
        const next = [...stack, { item: removed, index }];
        return next.slice(-120);
      });
      const nextItems = items.filter((item) => item.id !== itemId);
      return {
        ...prev,
        items: nextItems.map((item, itemIndex) => ({ ...item, index: itemIndex + 1 })),
      };
    });
    setSplitStatusTone("info");
    setSplitStatusText(t("split.deletedOne"));
  }, [t]);

  const undoDeleteSplitItem = useCallback(() => {
    setSplitUndoStack((prev) => {
      if (!prev.length) return prev;
      const next = [...prev];
      const last = next.pop();
      if (!last?.item) return next;
      setSplitContext((ctx) => {
        const current = Array.isArray(ctx.items) ? [...ctx.items] : [];
        const insertAt = Math.max(0, Math.min(Number(last.index) || current.length, current.length));
        current.splice(insertAt, 0, last.item);
        return {
          ...ctx,
          items: current.map((item, index) => ({ ...item, index: index + 1 })),
        };
      });
      setSplitStatusTone("info");
      setSplitStatusText(t("split.undoDone"));
      return next;
    });
  }, [t]);

  const setSplitEnhanceMode = useCallback(async (targetEnhance) => {
    const items = Array.isArray(splitContext.items) ? splitContext.items : [];
    const hasRemoved = !!splitContext.removedBaseImage;
    if (!items.length && !hasRemoved) return;
    const nextEnhance = targetEnhance !== false;
    if (nextEnhance === splitEnhanceEnabled) return;
    setSplitEnhanceEnabled(nextEnhance);
    setSplitEnhancing(nextEnhance);
    setSplitStatusTone("info");
    setSplitStatusText(nextEnhance ? t("split.enhancing") : t("split.qualityOriginal"));
    try {
      const sourceItems = nextEnhance
        ? items.map((item) => ({
            ...item,
            enhancedRectImage: "",
            enhancedRectWidth: 0,
            enhancedRectHeight: 0,
            enhancedEdgeImage: "",
            enhancedEdgeWidth: 0,
            enhancedEdgeHeight: 0,
            enhancedPolygonImage: "",
            enhancedPolygonWidth: 0,
            enhancedPolygonHeight: 0,
            paintedEnhancedRectImage: "",
            paintedEnhancedEdgeImage: "",
            paintedEnhancedPolygonImage: "",
          }))
        : items;
      const nextItems = await buildSplitItemDisplayList(sourceItems, {
        renderMode: splitRenderMode,
        shapeMode: splitShapeMode,
        backgroundColor: splitBackgroundColor,
        enhance: nextEnhance,
      });
      const removedDisplay = await buildRemovedDisplayImage(splitContext.removedBaseImage, {
        enhance: nextEnhance,
        cachedEnhanced: nextEnhance ? "" : splitContext.removedEnhancedImage,
      });
      setSplitContext((prev) => ({
        ...prev,
        items: nextItems,
        removedImage: removedDisplay.image,
        removedEnhancedImage: removedDisplay.enhancedImage,
      }));
      setSplitStatusTone("info");
      if (nextEnhance) {
        setSplitStatusText(t("split.enhanced", { count: nextItems.length }));
      } else {
        setSplitStatusText(t("split.qualityOriginal"));
      }
    } catch (err) {
      setSplitStatusTone("error");
      setSplitStatusText(
        t("split.loadFailed", {
          error: localizeRuntimeMessage(err?.message || t("common.unknownError"), t),
        })
      );
      setSplitEnhanceEnabled((prev) => !prev);
    } finally {
      setSplitEnhancing(false);
    }
  }, [splitContext.items, splitContext.removedBaseImage, splitContext.removedEnhancedImage, splitRenderMode, splitShapeMode, splitBackgroundColor, splitEnhanceEnabled, t]);

  const exportSplitItems = useCallback(async () => {
    const items = Array.isArray(splitContext.items) ? splitContext.items : [];
    if (!items.length) {
      setSplitStatusTone("error");
      setSplitStatusText(t("split.exportNoItems"));
      return;
    }
    setSplitExporting(true);
    setSplitStatusTone("info");
    setSplitStatusText("");
    try {
      const { count, fileName } = await downloadSplitItemsAsZip(splitContext, {
        maxItems: MAX_SPLIT_EXPORT_ITEMS,
        splitSource: splitUseRemovedSource ? "removed-background" : "original",
        groupMode: splitGroupMode,
        renderMode: splitRenderMode,
        shapeMode: splitShapeMode,
        backgroundColor: splitBackgroundColor,
        enhanced: splitEnhanceEnabled,
      });
      const successText = t("split.exportedZip", { file: fileName, count });
      setSplitStatusTone("info");
      setSplitStatusText(successText);
      setHistoryFolderMsg(successText);
    } catch (err) {
      setSplitStatusTone("error");
      setSplitStatusText(
        t("split.exportFailed", {
          error: localizeRuntimeMessage(err?.message || t("common.unknownError"), t),
        })
      );
    } finally {
      setSplitExporting(false);
    }
  }, [splitContext, splitUseRemovedSource, splitGroupMode, splitRenderMode, splitShapeMode, splitBackgroundColor, splitEnhanceEnabled, t]);

  const exportSplitItemsAsFiles = useCallback(async () => {
    const items = Array.isArray(splitContext.items) ? splitContext.items : [];
    if (!items.length) {
      setSplitStatusTone("error");
      setSplitStatusText(t("split.exportNoItems"));
      return;
    }
    setSplitExporting(true);
    setSplitStatusTone("info");
    setSplitStatusText("");
    try {
      const { count } = await downloadSplitItemsAsFiles(splitContext, {
        maxItems: MAX_SPLIT_EXPORT_ITEMS,
      });
      const successText = t("split.exportedFiles", { count });
      setSplitStatusTone("info");
      setSplitStatusText(successText);
      setHistoryFolderMsg(successText);
    } catch (err) {
      setSplitStatusTone("error");
      setSplitStatusText(
        t("split.exportFailed", {
          error: localizeRuntimeMessage(err?.message || t("common.unknownError"), t),
        })
      );
    } finally {
      setSplitExporting(false);
    }
  }, [splitContext, t]);

  const buildCurrentSplitHistoryRecord = useCallback((createdAt = Date.now()) => {
    const items = Array.isArray(splitContext.items) ? splitContext.items : [];
    if (!items.length) return null;
    const originalImage = splitContext.originalImage || splitContext.sourceImage || "";
    const splitItems = (Array.isArray(splitContext.baseItems) && splitContext.baseItems.length
      ? splitContext.baseItems.map((item, index) => ({
          ...item,
          index: index + 1,
          image: item.image || item.edgeImage || item.transparentImage || item.rectImage || "",
        }))
      : splitGroupMode === "standard"
        ? items
        : []
    ).slice(0, MAX_SPLIT_EXPORT_ITEMS);
    const clusterItems = splitGroupMode === "cluster"
      ? items.slice(0, MAX_SPLIT_EXPORT_ITEMS)
      : [];
    return {
      id: `split-history-${createdAt}`,
      createdAt,
      sourceKey: splitContext.key || "",
      sourceHash: hashSplitHistorySource(originalImage || splitContext.image || ""),
      fileStem: safeName(splitContext.fileStem || "image"),
      modelName: splitContext.modelName || "",
      promptText: splitContext.promptText || "",
      originalImage,
      sourceImage: splitContext.sourceImage || "",
      processImage: splitContext.processBaseImage || splitContext.processImage || "",
      clusterProcessImage: splitContext.clusterProcessImage || "",
      absorbedProcessImage: splitContext.absorbedProcessImage || "",
      width: splitContext.width || 0,
      height: splitContext.height || 0,
      items: items.slice(0, MAX_SPLIT_EXPORT_ITEMS),
      splitItems,
      clusterItems,
      groupMode: splitGroupMode,
      splitSource: splitUseRemovedSource ? "removed-background" : "original",
      renderMode: splitRenderMode,
      shapeMode: splitShapeMode,
      backgroundColor: splitBackgroundColor,
      enhanced: splitEnhanceEnabled,
      timing: splitTiming,
    };
  }, [
    splitBackgroundColor,
    splitContext,
    splitEnhanceEnabled,
    splitGroupMode,
    splitRenderMode,
    splitShapeMode,
    splitTiming,
    splitUseRemovedSource,
  ]);

  const persistSplitHistoryRecord = useCallback(async (record, options = {}) => {
    const silent = options?.silent === true;
    const items = Array.isArray(record?.items) ? record.items : [];
    if (!items.length) {
      if (!silent) {
        setSplitStatusTone("error");
        setSplitStatusText(t("split.exportNoItems"));
      }
      return null;
    }
    if (!historyDirHandle) {
      if (!silent) {
        setSplitStatusTone("error");
        setSplitStatusText(t("split.historyFolderRequired"));
      }
      return null;
    }
    setSplitHistorySaving(true);
    setSplitStatusTone("info");
    setSplitStatusText(t("split.historySaving"));
    try {
      const canWrite = await ensureDirectoryPermission(historyDirHandle, true);
      if (!canWrite) {
        throw new Error(t("split.historyWriteDenied"));
      }
      const recordKey = getSplitHistoryMergeKey(record);
      const existing = splitHistoryRecords.find((item) => recordKey && getSplitHistoryMergeKey(item) === recordKey);
      const saveRecord = existing ? mergeSplitHistoryRecords(existing, record) : record;
      const saved = await saveSplitHistoryToLocalFolder(historyDirHandle, saveRecord);
      setSplitHistoryRecords((prev) => upsertSplitHistoryRecord(prev, saved));
      const successText = t("split.historySaved", { folder: saved.folderName, count: saved.items.length });
      setSplitStatusTone("info");
      setSplitStatusText(successText);
      setHistoryFolderMsg(successText);
      return saved;
    } catch (err) {
      setSplitStatusTone("error");
      setSplitStatusText(
        t("split.historySaveFailed", {
          error: localizeRuntimeMessage(err?.message || t("common.unknownError"), t),
        })
      );
      return null;
    } finally {
      setSplitHistorySaving(false);
    }
  }, [historyDirHandle, splitHistoryRecords, t]);

  useEffect(() => {
    const nonce = Number(splitHistoryAutoSaveNonce) || 0;
    if (!nonce || splitHistoryAutoSavedNonceRef.current === nonce) return undefined;
    if (splitHistoryAutoSavingNonceRef.current === nonce) return undefined;
    if (!historyDirHandle || splitBusy || splitEnhancing || splitExporting || splitHistorySaving) return undefined;
    const record = buildCurrentSplitHistoryRecord(Date.now());
    if (!record) return undefined;
    const hasProcessPreview = splitGroupMode === "cluster"
      ? !!record.processImage && !!record.clusterProcessImage && !!record.absorbedProcessImage
      : !!record.processImage;
    if (!hasProcessPreview) return undefined;
    splitHistoryAutoSavingNonceRef.current = nonce;
    (async () => {
      await persistSplitHistoryRecord(record, { silent: true });
      splitHistoryAutoSavedNonceRef.current = nonce;
      if (splitHistoryAutoSavingNonceRef.current === nonce) {
        splitHistoryAutoSavingNonceRef.current = 0;
      }
    })();
    return undefined;
  }, [
    buildCurrentSplitHistoryRecord,
    historyDirHandle,
    persistSplitHistoryRecord,
    splitBusy,
    splitEnhancing,
    splitExporting,
    splitGroupMode,
    splitHistoryAutoSaveNonce,
    splitHistorySaving,
  ]);

  const upscaleSplitHistoryRecord = useCallback(async (record) => {
    const recordId = record?.id || record?.folderName || "";
    if (!recordId) return;
    const updateRecord = (patch = {}) => {
      setSplitHistoryRecords((prev) => prev.map((item) => ((item.id || item.folderName) === recordId ? { ...item, ...patch } : item)));
    };
    const sourceItems = Array.isArray(record?.clusterItems) && record.clusterItems.length
      ? record.clusterItems
      : Array.isArray(record?.items)
        ? record.items
        : [];
    if (!sourceItems.length) return;
    const bailianKey = normalizeApiKeys(apiKeys).bailian;
    if (!bailianKey) {
      const message = t("split.upscaleNoKey");
      updateRecord({
        upscaleError: message,
        upscaleErrorAt: Date.now(),
      });
      setSplitStatusTone("error");
      setSplitStatusText(message);
      return;
    }
    setSplitHistoryUpscalingIds((prev) => {
      const next = new Set(prev);
      next.add(recordId);
      return next;
    });
    updateRecord({
      upscaleError: "",
      upscaleErrorAt: 0,
    });
    setSplitStatusTone("info");
    setSplitStatusText(t("split.upscaling"));
    try {
      const upscaledItems = [];
      for (let index = 0; index < sourceItems.length; index += 1) {
        const item = sourceItems[index];
        if (!item?.image) continue;
        const afterImage = await callWan21ImageSuperResolution(proxyUrl, item.image, {
          apiBaseUrl: DEFAULT_API_BASE_URLS.bailian,
          apiKey: bailianKey,
        });
        upscaledItems.push({
          index: index + 1,
          beforeImage: item.image,
          afterImage,
        });
      }
      let nextRecord = {
        ...record,
        upscaledItems,
        upscaledAt: Date.now(),
        upscaleError: "",
        upscaleErrorAt: 0,
      };
      if (historyDirHandle) {
        try {
          const canWrite = await ensureDirectoryPermission(historyDirHandle, true);
          if (canWrite) {
            nextRecord = await saveSplitHistoryToLocalFolder(historyDirHandle, nextRecord);
          }
        } catch {
          // Keep the in-memory upscale result even if folder sync fails.
        }
      }
      setSplitHistoryRecords((prev) => prev.map((item) => ((item.id || item.folderName) === recordId ? nextRecord : item)));
      setSplitStatusTone("info");
      setSplitStatusText(t("split.upscaled", { count: upscaledItems.length }));
    } catch (err) {
      const rawMessage = err?.message || t("common.unknownError");
      const localizedMessage = localizeRuntimeMessage(rawMessage, t);
      const isProxyNetworkError = /failed to fetch|networkerror|load failed/i.test(String(rawMessage));
      const errorText = isProxyNetworkError ? `${localizedMessage} ${t("split.upscaleProxyHint")}` : localizedMessage;
      let nextRecord = {
        ...record,
        upscaledItems: [],
        upscaleError: errorText,
        upscaleErrorAt: Date.now(),
      };
      if (historyDirHandle) {
        try {
          const canWrite = await ensureDirectoryPermission(historyDirHandle, true);
          if (canWrite) {
            nextRecord = await saveSplitHistoryToLocalFolder(historyDirHandle, nextRecord);
          }
        } catch {
          // Keep the visible per-record error even if folder sync fails.
        }
      }
      setSplitHistoryRecords((prev) => prev.map((item) => ((item.id || item.folderName) === recordId ? nextRecord : item)));
      setSplitStatusTone("error");
      setSplitStatusText(
        t("split.upscaleFailed", {
          error: errorText,
        })
      );
    } finally {
      setSplitHistoryUpscalingIds((prev) => {
        const next = new Set(prev);
        next.delete(recordId);
        return next;
      });
    }
  }, [apiKeys, historyDirHandle, proxyUrl, t]);

  const clearAllSelections = useCallback(() => {
    if (typeof document !== "undefined" && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setSelectedAtlasItems([]);
    setAtlasThumbnail(null);
  }, []);

  const reorderAtlasSelection = useCallback((fromKey, toKey) => {
    if (!fromKey || !toKey || fromKey === toKey) return;
    setSelectedAtlasItems((prev) => {
      const fromIndex = prev.findIndex((item) => item.key === fromKey);
      const toIndex = prev.findIndex((item) => item.key === toKey);
      if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) return prev;
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
    setAtlasThumbnail(null);
  }, []);

  const generateAtlasThumbnail = useCallback(async () => {
    if (!selectedAtlasItems.length) {
      setHistoryFolderMsg(t("history.selectImagesFirst"));
      return;
    }
    setAtlasBusy(true);
    try {
      const ordered = [...selectedAtlasItems];
      const sources = await Promise.all(
        ordered.map(async (item) => {
          const normalized = normalizeImageValue(item.image, apiBaseUrl);
          if (!normalized) return null;
          const proxied = await proxyFetchImageAsDataUrl(proxyUrl, normalized);
          return normalizeImageValue(proxied, apiBaseUrl);
        })
      );
      const thumbDataUrl = await createAtlasThumbnailDataUrl(sources.filter(Boolean), { rows: 3, cellWidth: 256, cellHeight: 256 });
      if (!thumbDataUrl) {
        setHistoryFolderMsg(t("history.thumbnailFailed"));
        return;
      }
      setAtlasThumbnail(thumbDataUrl);
      setHistoryFolderMsg(t("history.thumbnailReady", { count: ordered.length }));
    } catch (err) {
      setHistoryFolderMsg(t("history.thumbnailFailedDetail", { error: localizeRuntimeMessage(err?.message || t("common.unknownError"), t) }));
    } finally {
      setAtlasBusy(false);
    }
  }, [selectedAtlasItems, apiBaseUrl, proxyUrl, t]);

  const exportAtlasSelection = useCallback(async () => {
    if (!historyDirHandle) {
      setHistoryFolderMsg(t("history.selectHistoryFolderFirst"));
      return;
    }
    if (!selectedAtlasItems.length) {
      setHistoryFolderMsg(t("history.selectExportImagesFirst"));
      return;
    }

    setAtlasBusy(true);
    try {
      const canWrite = await ensureDirectoryPermission(historyDirHandle, true);
      if (!canWrite) {
        setHistoryFolderMsg(t("history.folderWriteDeniedExport"));
        return;
      }

      const ordered = [...selectedAtlasItems];
      let thumbDataUrl = atlasThumbnail;
      if (!thumbDataUrl) {
        const sources = await Promise.all(
          ordered.map(async (item) => {
            const normalized = normalizeImageValue(item.image, apiBaseUrl);
            if (!normalized) return null;
            const proxied = await proxyFetchImageAsDataUrl(proxyUrl, normalized);
            return normalizeImageValue(proxied, apiBaseUrl);
          })
        );
        thumbDataUrl = await createAtlasThumbnailDataUrl(sources.filter(Boolean), { rows: 3, cellWidth: 256, cellHeight: 256 });
        if (thumbDataUrl) setAtlasThumbnail(thumbDataUrl);
      }

      const atlasRoot = await historyDirHandle.getDirectoryHandle("atlas", { create: true });
      const folderName = formatAtlasFolderName(ordered);
      const atlasDir = await atlasRoot.getDirectoryHandle(folderName, { create: true });
      const manifestItems = [];

      for (let index = 0; index < ordered.length; index += 1) {
        const item = ordered[index];
        const normalized = normalizeImageValue(item.image, apiBaseUrl);
        if (!normalized) continue;
        const stem = buildAtlasImageFileStem(item, index);
        let fileName = `${stem}.png`;
        if (normalized.startsWith("data:image/")) {
          const data = dataUrlToBytes(normalized);
          if (!data) continue;
          fileName = `${stem}.${data.ext}`;
          await writeBinaryFile(atlasDir, fileName, data.bytes);
        } else if (isObjectUrl(normalized)) {
          // 从文件夹加载的图是 blob: 句柄，这里取回真字节再写盘。
          const local = await toBytes(normalized);
          if (!local) continue;
          fileName = `${stem}.${local.ext}`;
          await writeBinaryFile(atlasDir, fileName, local.bytes);
        } else if (/^https?:\/\//i.test(normalized)) {
          const remote = await fetchImageBytes(normalized);
          fileName = `${stem}.${remote.ext}`;
          await writeBinaryFile(atlasDir, fileName, remote.bytes);
        } else {
          continue;
        }
        manifestItems.push({
          index: index + 1,
          file: fileName,
          theme: item.theme || "",
          turnId: item.turnId,
          turnSeq: item.turnSeq,
          modelId: item.modelId,
          modelName: item.modelName || "",
          promptKey: item.promptKey,
        });
      }

      if (thumbDataUrl) {
        const thumb = dataUrlToBytes(thumbDataUrl);
        if (thumb) {
          await writeBinaryFile(atlasDir, `thumbnail.${thumb.ext}`, thumb.bytes);
        }
      }

      await writeTextFile(
        atlasDir,
        "manifest.json",
        JSON.stringify(
          {
            createdAt: Date.now(),
            itemCount: manifestItems.length,
            maxSelectable: MAX_ATLAS_SELECTED_IMAGES,
            rows: 3,
            items: manifestItems,
          },
          null,
          2
        )
      );
      setHistoryFolderMsg(t("history.atlasExported", { folder: folderName }));
    } catch (err) {
      setHistoryFolderMsg(t("history.exportFailed", { error: localizeRuntimeMessage(err?.message || t("common.unknownError"), t) }));
    } finally {
      setAtlasBusy(false);
    }
  }, [historyDirHandle, selectedAtlasItems, atlasThumbnail, apiBaseUrl, proxyUrl, t]);

  const loadHistoryFromFolder = useCallback(async (dirHandle) => {
    if (!dirHandle) return false;
    const canRead = await ensureDirectoryPermission(dirHandle, false);
    if (!canRead) {
      setHistoryFolderMsg(t("history.folderReadDenied"));
      return false;
    }
    // 换文件夹 / 重新加载：上一批输出图的 blob: 句柄和输入图缓存都作废，
    // 不回收的话映射表会一直攒着（旧 turn 已经从 state 里扔了，URL 还在）。
    releaseObjectUrls();
    clearInputCache();
    const apiConfig = await loadApiConfigFromLocalFolder(dirHandle);
    const loadedApiKeys = normalizeApiKeys(apiConfig);
    setApiKeys(loadedApiKeys);
    setDraftApiKeys(loadedApiKeys);
    setApiKeySavedAt(apiConfig.exists ? Date.now() : null);
    const loadedGptAssistConfig = await loadGptAssistFromLocalFolder(dirHandle);
    setGptAssistPrompt(loadedGptAssistConfig.prompt);
    setDraftGptAssistPrompt(loadedGptAssistConfig.prompt);
    setGptAssistSendPromptText(loadedGptAssistConfig.sendPromptText);
    setDraftGptAssistSendPromptText(loadedGptAssistConfig.sendPromptText);
    setGptAssistSendPromptImage(loadedGptAssistConfig.sendPromptImage);
    setDraftGptAssistSendPromptImage(loadedGptAssistConfig.sendPromptImage);
    setStyleThemeAssistPrompt(loadedGptAssistConfig.styleThemePrompt);
    setDraftStyleThemeAssistPrompt(loadedGptAssistConfig.styleThemePrompt);
    setGptAssistSavedAt(Date.now());
    const loadedAgentConfig = await loadAgentSkillFromLocalFolder(dirHandle);
    setAgentSkill(loadedAgentConfig.skill);
    setDraftAgentSkill(loadedAgentConfig.skill);
    setAgentPromptCount(loadedAgentConfig.count);
    setDraftAgentPromptCount(loadedAgentConfig.count);
    setAgentSendImage(loadedAgentConfig.sendImage);
    setDraftAgentSendImage(loadedAgentConfig.sendImage);
    const templatePayload = await loadTemplatesFromLocalFolder(dirHandle);
    if (templatePayload) {
      setTemplates(templatePayload.templates);
      setActiveTemplateId(templatePayload.activeTemplateId);
    } else {
      const fallbackTemplates = normalizeTemplates(DEFAULT_TEMPLATES);
      setTemplates(fallbackTemplates);
      setActiveTemplateId(null);
    }
    const styleTemplatePayload = await loadStyleTemplatesFromLocalFolder(dirHandle);
    if (styleTemplatePayload) {
      setStyleTemplates(styleTemplatePayload.templates);
      setActiveStyleTemplateId(styleTemplatePayload.activeTemplateId || styleTemplatePayload.templates[0]?.id || null);
    } else {
      const fallbackStyleTemplates = normalizeStyleTemplates(DEFAULT_STYLE_TEMPLATES);
      setStyleTemplates(fallbackStyleTemplates);
      setActiveStyleTemplateId(fallbackStyleTemplates[0]?.id || null);
    }
    const loadedTurns = await loadTurnsFromLocalFolder(dirHandle);
    const loadedSplitHistory = await loadSplitHistoryFromLocalFolder(dirHandle);
    const loadedChat = await loadChatFromLocalFolder(dirHandle);
    const detectTemplatePayload = await loadDetectionTemplatesFromLocalFolder(dirHandle);
    if (detectTemplatePayload) {
      setDetectTemplates(detectTemplatePayload.templates);
      setActiveDetectTemplateId(detectTemplatePayload.activeTemplateId);
    } else {
      setDetectTemplates(normalizeDetectionTemplates(DEFAULT_DETECTION_TEMPLATES));
      setActiveDetectTemplateId(null);
    }
    setSelectedAtlasItems([]);
    setAtlasThumbnail(null);
    setSplitHistoryRecords(consolidateSplitHistoryRecords(loadedSplitHistory));
    setChatMessages(loadedChat);
    chatSeqRef.current = loadedChat.length
      ? loadedChat.reduce((m, c) => Math.max(m, Number(c.seq) || 0), 0) + 1
      : 1;
    const nextTurns = [...loadedTurns].sort((a, b) => b.seq - a.seq);
    setTurns(nextTurns);
    setHiddenTurnIds([]);
    setActiveTurnId(nextTurns[0]?.id || null);
    if (loadedTurns.length) {
      const maxSeq = loadedTurns.reduce((m, t) => Math.max(m, Number(t.seq) || 0), 0);
      seqRef.current = maxSeq + 1;
    } else {
      seqRef.current = 1;
    }
    setHistoryFolderMsg(
      templatePayload
        ? t("history.folderLoadedWithTemplates", {
            turns: loadedTurns.length,
            templates: templatePayload.templates.length,
            styleTemplates: styleTemplatePayload?.templates?.length || MAX_STYLE_TEMPLATES,
          })
        : t("history.folderLoadedInitialized", {
            turns: loadedTurns.length,
            templates: MAX_TEMPLATES,
            styleTemplates: styleTemplatePayload?.templates?.length || MAX_STYLE_TEMPLATES,
          })
    );
    return true;
  }, [t]);

  const handlePickHistoryFolder = useCallback(async (options = {}) => {
    const source = options?.source === "auto" ? "auto" : "manual";
    if (!supportsFileSystemAccess()) {
      setHistoryFolderMsg(t("history.browserUnsupported"));
      return;
    }
    if (isPickingHistoryFolderRef.current) return;
    if (source === "auto") {
      hasAutoPromptedHistoryFolderRef.current = true;
    }
    isPickingHistoryFolderRef.current = true;
    setIsPickingHistoryFolder(true);
    try {
      const dirHandle = await window.showDirectoryPicker({ mode: "readwrite" });
      const loaded = await loadHistoryFromFolder(dirHandle);
      if (!loaded) return;
      setHistoryDirHandle(dirHandle);
      setHistoryDirName(dirHandle.name || "");
    } catch (err) {
      if (String(err?.name || "") === "AbortError") return;
      if (/File picker already active/i.test(String(err?.message || ""))) return;
      setHistoryFolderMsg(t("history.pickFolderFailed", { error: localizeRuntimeMessage(err?.message || t("common.unknownError"), t) }));
    } finally {
      isPickingHistoryFolderRef.current = false;
      setIsPickingHistoryFolder(false);
    }
  }, [loadHistoryFromFolder, t]);

  const handleGenerate = useCallback(async () => {
    if (!proxyUrl.trim()) { setShowSettings(true); return; }
    const effectiveModelIds = taskMode === "style" ? selectedModels.slice(0, 1) : selectedModels;
    const promptVariants = getComposerPromptVariants(
      taskMode,
      prompt,
      taskMode === "compare" ? comparePrompts.slice(0, compareCount) : comparePrompts,
      styleThemes
    );
    const hasPromptInput = promptVariants.some((variant) => variant.prompt.trim());
    const inputBatch = (Array.isArray(uploadedInputImages) ? uploadedInputImages : [])
      .map((item) => (typeof item === "string" ? item : ""))
      .filter(Boolean)
      .slice(0, MAX_INPUT_IMAGES_PER_BATCH);
    const fallbackInput = typeof uploadedImage === "string" && uploadedImage ? [uploadedImage] : [];
    const resolvedInputBatch = inputBatch.length ? inputBatch : fallbackInput;
    const hasImageInput = !!resolvedInputBatch.length || (taskMode === "style" && styleReferenceImages.length > 0);
    if (!effectiveModelIds.length || (!hasPromptInput && !hasImageInput)) return;

    const now = Date.now();
    const turnModelCounts = effectiveModelIds.reduce((acc, mid) => {
      acc[mid] = Math.max(1, Math.min(8, Number(modelCounts[mid]) || 1));
      return acc;
    }, {});
    const normalizedPromptVariants = promptVariants.map((variant) => ({
      ...variant,
      prompt: variant.prompt || "",
    }));
    const turnInputImages = resolvedInputBatch.length ? resolvedInputBatch : [null];
    const queuedTurns = turnInputImages.map((referenceImage, index) => ({
      id: now + index * 1000 + Math.floor(Math.random() * 1000),
      seq: seqRef.current + index,
      createdAt: now + index,
      mode: taskMode,
      prompt: taskMode === "compare" ? "" : (prompt || ""),
      styleBasePrompt: taskMode === "style" ? (prompt || "") : "",
      styleThemes: taskMode === "style" ? normalizeStyleThemes(styleThemes) : [],
      promptVariants: normalizedPromptVariants,
      apiBaseUrl: resolveApiBaseUrl(apiBaseUrl),
      apiKeys: normalizeApiKeys(apiKeys),
      groupPlatforms: normalizeGroupPlatforms(groupPlatforms),
      aspectRatio: normalizeAspectRatio(aspectRatio),
      qwenPromptExtend,
      qwenPromptExtendMode,
      referenceImage,
      styleReferenceImages: taskMode === "style" ? styleReferenceImages.slice(0, MAX_STYLE_REFERENCE_IMAGES) : [],
      selectedModelIds: [...effectiveModelIds],
      modelCounts: turnModelCounts,
      proxyUrl: proxyUrl.trim(),
      status: "queued",
      results: normalizedPromptVariants.flatMap((variant) =>
        effectiveModelIds.map((mid) => ({
          modelId: mid,
          modelName: IMAGE_MODELS.find((m) => m.id === mid)?.name || mid,
          promptKey: variant.key,
          promptLabel: variant.label,
          promptText: variant.prompt || "",
          requestedCount: turnModelCounts[mid] || 1,
          status: "loading",
          images: [],
          error: null,
        }))
      ),
    }));
    const displayTurns = [...queuedTurns].reverse();
    seqRef.current += queuedTurns.length;
    setActiveTurnId(displayTurns[0]?.id || null);
    setTurns((prev) => [...displayTurns, ...prev]);
    if (queuedTurns.length > 1) {
      setHistoryFolderMsg(t("history.createdTasks", { count: queuedTurns.length }));
    }
    if (taskMode === "compare") {
      compareEditors.slice(0, compareCount).forEach((ed) => ed.setText((prev) => clearPlaceholderValues(prev), { record: false }));
    } else {
      promptEditor.setText((prev) => clearPlaceholderValues(prev), { record: false });
    }
  }, [proxyUrl, selectedModels, modelCounts, taskMode, prompt, comparePrompts, compareCount, compareEditors, styleThemes, styleReferenceImages, apiKeys, apiBaseUrl, aspectRatio, qwenPromptExtend, qwenPromptExtendMode, groupPlatforms, uploadedInputImages, uploadedImage, promptEditor, t]);

  const removeTurnFromPage = useCallback((turnId) => {
    const targetTurn = turns.find((item) => item.id === turnId) || null;
    setTurns((prev) => prev.filter((t) => t.id !== turnId));
    setHiddenTurnIds((prev) => prev.filter((id) => id !== turnId));
    setSelectedAtlasItems((prev) => prev.filter((item) => item.turnId !== turnId));
    setRetryingImageKeys((prev) => {
      const next = new Set();
      prev.forEach((key) => {
        if (!String(key).startsWith(`${turnId}:`)) next.add(key);
      });
      return next;
    });
    setAtlasThumbnail(null);
    setActiveTurnId((prev) => (prev === turnId ? null : prev));
    abortTurnTasks(turnId);
    return targetTurn;
  }, [abortTurnTasks, turns]);

  const hideTurn = useCallback((turnId) => {
    removeTurnFromPage(turnId);
  }, [removeTurnFromPage]);

  const deleteTurn = useCallback(async (turnId) => {
    const targetTurn = removeTurnFromPage(turnId);

    if (!historyDirHandle || !targetTurn) return;
    try {
      const canWrite = await ensureDirectoryPermission(historyDirHandle, true);
      if (!canWrite) {
        setHistoryFolderMsg(t("history.folderWriteDeniedDelete"));
        return;
      }
      const dirName = getTurnDirName(targetTurn);
      await historyDirHandle.removeEntry(dirName, { recursive: true });
      setHistoryFolderMsg(t("history.deletedLocal", { seq: targetTurn.seq }));
    } catch (err) {
      setHistoryFolderMsg(t("history.deleteLocalFailed", { seq: targetTurn?.seq || "?", error: localizeRuntimeMessage(err?.message || t("common.unknownError"), t) }));
    }
  }, [historyDirHandle, removeTurnFromPage, t]);

  const reuseTurn = useCallback((turn) => {
    const promptVariants = getTurnPromptVariants(turn);
    const mode = getTurnMode(turn);
    const primaryPrompt = promptVariants[0]?.prompt || turn.prompt || "";
    if (mode === "style") {
      setTaskMode("style");
      const styleBasePrompt =
        typeof turn.styleBasePrompt === "string" && turn.styleBasePrompt.trim()
          ? turn.styleBasePrompt
          : primaryPrompt;
      promptEditor.resetText(styleBasePrompt);
      compareEditors.forEach((ed, i) => ed.resetText(DEFAULT_COMPARE_PROMPTS[i]));
      setCompareCount(2);
      setStyleThemes(normalizeStyleThemes(turn.styleThemes));
      setStyleReferenceImages(
        (Array.isArray(turn.styleReferenceImages) ? turn.styleReferenceImages : [])
          .map((item) => (typeof item === "string" ? item : ""))
          .filter(Boolean)
          .slice(0, MAX_STYLE_REFERENCE_IMAGES)
      );
    } else if (mode === "compare") {
      setTaskMode("compare");
      promptEditor.resetText(primaryPrompt);
      const variantCount = Math.max(2, Math.min(MAX_COMPARE_PROMPTS, promptVariants.length));
      setCompareCount(variantCount);
      compareEditors.forEach((ed, i) => ed.resetText(promptVariants[i]?.prompt || ""));
      setStyleThemes(normalizeStyleThemes(DEFAULT_STYLE_THEMES));
      setStyleReferenceImages([]);
    } else {
      setTaskMode("single");
      promptEditor.resetText(primaryPrompt);
      compareEditors.forEach((ed, i) => ed.resetText(DEFAULT_COMPARE_PROMPTS[i]));
      setCompareCount(2);
      setStyleThemes(normalizeStyleThemes(DEFAULT_STYLE_THEMES));
      setStyleReferenceImages([]);
    }
    const nextSelectedModels =
      Array.isArray(turn.selectedModelIds) && turn.selectedModelIds.length
        ? mode === "style"
          ? turn.selectedModelIds.slice(0, 1)
          : turn.selectedModelIds
        : mode === "style"
        ? DEFAULT_SELECTED_MODELS.slice(0, 1)
        : DEFAULT_SELECTED_MODELS;
    setSelectedModels(nextSelectedModels);
    if (turn.modelCounts && typeof turn.modelCounts === "object") {
      setModelCounts((prev) => ({ ...prev, ...turn.modelCounts }));
      const firstSelectedModel = nextSelectedModels[0] || null;
      if (firstSelectedModel && typeof turn.modelCounts[firstSelectedModel] === "number") {
        setLastEditedCount(Math.max(1, Math.min(8, Number(turn.modelCounts[firstSelectedModel]) || 1)));
      }
    }
    if (turn.apiKeys && typeof turn.apiKeys === "object") {
      const nextApiKeys = mergeApiKeys(turn.apiKeys, apiKeys);
      setApiKeys(nextApiKeys);
      setDraftApiKeys(nextApiKeys);
    }
    setApiBaseUrl(resolveApiBaseUrl(turn.apiBaseUrl));
    setAspectRatio(normalizeAspectRatio(turn.aspectRatio ?? turn.geminiAspectRatio));
    if (turn.referenceImage) {
      setUploadedInputImages([turn.referenceImage]);
      setUploadedImage(turn.referenceImage);
      setUploadedPreview(turn.referenceImage);
    } else {
      setUploadedInputImages([]);
      setUploadedImage(null);
      setUploadedPreview(null);
      if (fileRef.current) fileRef.current.value = "";
    }
    activePromptFieldRef.current = mode === "compare" ? 0 : "single";
    setActivePage("workspace");
    setHistoryFolderMsg(t("history.reusedTurn", { seq: turn.seq || "?" }));
    requestAnimationFrame(() => {
      composerSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      requestAnimationFrame(() => {
        const targetRef = mode === "compare" ? compareAInputRef : promptInputRef;
        targetRef.current?.focus?.({ end: true, preventScroll: true });
      });
    });
  }, [apiKeys, compareEditors, promptEditor, t]);

  // ─── 对话（Chat）：发送 / 评级 / 复现 ───
  // 用一条记录的 prompt + 输入（图或文本）跑一次补全，把结果写回该记录。
  // 检测单个「输入+输出」小组：把结果打补丁进 record.items[itemIndex]，并把整条记录标记为待落盘。
  // payload 是显式的请求规格 {image, text, expected, resultField}，刻意不传整个 item —— 否则
  // 以后容易有人从这个闭包快照里读 rating/status，拿到的是发起时的旧值。
  const runChatItem = useCallback(
    async (recordId, itemId, promptText, payload = {}) => {
      const {
        image = "",
        text = "",
        expected = "",
        resultField = DEFAULT_DETECT_RESULT_FIELD,
        compare = [],
        // 每个小组自带模型 id（多选检测时同一批用例会跑多个模型）。缺省回到原来那个。
        modelId = DEFAULT_CHAT_MODEL,
      } = payload;
      const patchItem = (patch) =>
        setChatMessages((prev) =>
          prev.map((m) =>
            m.id === recordId
              ? {
                  ...m,
                  folderSyncedAt: null,
                  items: m.items.map((it) => (it.id === itemId ? { ...it, ...patch } : it)),
                }
              : m
          )
        );
      // 平台 / 兼容路径都从注册表取：百炼走 /compatible-mode/v1/...，LiteLLM 中继走 /v1/...。
      const detectModel = getDetectModel(modelId);
      if (!detectModel) {
        patchItem({ status: "error", error: `Unknown detection model: ${modelId}` });
        return;
      }
      // 没有视觉通道的模型（gemma4 是私有化部署的文本模型）收不了图，直接标掉，
      // 不发请求 —— 否则上游会把 base64 当普通文本吃掉，返回一段看不出问题的胡话。
      if (image && !detectModel.vision) {
        patchItem({ status: "error", error: t("detect.modelNoVision", { model: detectModel.name }) });
        return;
      }
      const chatKey = getApiKeyForPlatform(apiKeys, detectModel.platform);
      if (!chatKey) {
        patchItem({
          status: "error",
          error: t("detect.missingPlatformKey", { platform: detectModel.platform }),
        });
        return;
      }
      // 用例在上、检测指令在下（顺序见 buildDetectionRequestText，有单测盯着）。
      const requestText = buildDetectionRequestText(promptText, text);
      // 批量并发时上游偶发把"第一个"请求判成 401/invalid token（冷启动或突发限流），
      // 而同批其余请求正常。这类瞬时鉴权错误不是真的坏 Key，客户端重试一次即可恢复。
      const callOnce = () =>
        callChatCompletion(proxyUrl.trim(), {
          model: detectModel.id,
          messages: [buildChatUserMessage(requestText, image ? [image] : [])],
          apiKey: chatKey,
          apiPlatform: detectModel.platform,
          apiBaseUrl: getDefaultApiBaseUrl(detectModel.platform),
          targetPath: detectModel.targetPath,
        });
      try {
        let outputText;
        try {
          outputText = await callOnce();
        } catch (firstErr) {
          // 单次退避后再试一次；仍失败则抛出原始错误。
          await new Promise((r) => setTimeout(r, 700 + Math.floor(Math.random() * 400)));
          outputText = await callOnce().catch(() => {
            throw firstErr;
          });
        }
        // 自动判定必须跟 status:"done" 同一次原子写入。若拆成批量跑完后单独一趟：
        // 最后一个 item 落 done 会让整条记录变成「全部非 loading」，落盘 effect 立刻拿
        // 没有评级的快照开始写盘，等评级补上后那次 save 的回调又会给当前记录盖上
        // truthy 的 folderSyncedAt —— 磁盘没评级、内存标记已同步，评级就丢了。
        // 只有「文本用例 + 有期望结果」才判定。没有 expected 的用例（纯字符串数组）
        // 本来就不参与自动判定，对它标契约未兑现只会画出一个没有解释的琥珀边框。
        // 数组（多个可接受值）和对象（字段映射）都按长度判断有没有表达期望。
        const hasExpected = expected
          && (Array.isArray(expected)
            ? expected.length > 0
            : typeof expected === "object"
            ? Object.keys(expected).length > 0
            : true);
        const judged = text && hasExpected
          ? judgeDetectionOutput(outputText, expected, { compare, resultField })
          : { resultValue: "", rating: null, parseFailed: false, fields: [] };
        patchItem({
          status: "done",
          outputText,
          error: null,
          resultValue: judged.resultValue,
          parseFailed: judged.parseFailed,
          fields: Array.isArray(judged.fields) ? judged.fields : [],
          // 只有拿到期望结果时才自动判定；没有 expected 的用例和图片小组保持待判，由人工点。
          ...(judged.rating ? { rating: judged.rating, autoRated: true } : {}),
        });
      } catch (err) {
        patchItem({ status: "error", error: err?.message || t("chat.error") });
      }
    },
    [apiKeys, proxyUrl, t]
  );

  // 批量检测：一次发送 = 一条记录（同一提示词），每个输入（一张图 / 一条文本用例）
  // = 记录里的一个「输入+输出」小组。图片与文本用例互斥，不会同时存在。
  const handleChatSend = useCallback(async () => {
    if (chatSending) return;
    if (!proxyUrl.trim()) { setShowSettings(true); return; }
    const promptText = (chatEditor.value || "").trim();
    const images = chatImages.filter((img) => typeof img === "string" && img);
    const textCases = Array.isArray(chatTextCases) ? chatTextCases.filter((c) => c?.text) : [];
    if (!promptText) return;
    const activeTemplate = detectTemplates.find((tpl) => tpl.id === activeDetectTemplateId) || null;
    const templateId = activeTemplate?.id || null;
    const templateTitle = activeTemplate?.title || "";
    // 比对字段名快照到记录上，不在重跑时再去读当前模版 —— 记录已经快照了
    // prompt/templateId/templateTitle 就是为了自描述；否则改过模版后重跑一条，
    // 同一记录里就会出现「一部分按 result 判、一部分按 verdict 判」。
    const resultField = (chatResultField || "").trim() || DEFAULT_DETECT_RESULT_FIELD;
    // compare 随记录快照，重跑时按记录里的值判定。
    const compareFields = Array.isArray(chatCompareFields) ? chatCompareFields : [];
    const baseTime = Date.now();
    // 勾了几个模型就发几条记录（一条记录一个模型）。这样每张卡的错误率、模版统计、
    // 导出和重跑都还是「一个模型一套结论」，两个模型并排放就是对比视图。
    // 若混在一条记录里，卡头的错误率会把两条链路的红标加在一起，失去对比意义。
    // 按注册表顺序跑：结果卡片的上下顺序和 chip 的左右顺序一致，不随勾选先后变。
    const picked = normalizeSelectedDetectModels(selectedDetectModels);
    const runModels = DETECT_MODELS.map((m) => m.id).filter((id) => picked.includes(id));
    const makeItem = (recordId, index, extra) => ({
      id: `${recordId}-${index}-${Math.floor(Math.random() * 100000)}`,
      image: "",
      text: "",
      expected: "",
      note: "",
      outputText: "",
      resultValue: "",
      status: "loading",
      error: null,
      rating: null,
      autoRated: false,
      parseFailed: false,
      fields: [],
      ...extra,
    });
    // 每个模型一条记录，同一批输入各跑一遍。
    const plans = runModels.map((modelId, modelIndex) => {
      const recordId = baseTime + modelIndex * 1000 + Math.floor(Math.random() * 1000);
      // 三路分支，「只有指令」的兜底放最后（无图无用例时仍跑一个纯文本小组）。
      const items = textCases.length
        ? textCases.map((c, index) =>
            makeItem(recordId, index, { text: c.text, expected: c.expected || "", note: c.note || "" })
          )
        : images.length
        ? images.map((img, index) => makeItem(recordId, index, { image: img }))
        : [makeItem(recordId, 0)];
      return {
        modelId,
        record: {
          id: recordId,
          seq: chatSeqRef.current + modelIndex,
          createdAt: baseTime,
          model: modelId,
          templateId,
          templateTitle,
          resultField,
          compareFields,
          prompt: promptText,
          items,
          folderSyncedAt: null,
        },
      };
    });
    chatSeqRef.current += plans.length;
    // 新记录排在最前，并保持选择顺序（第一个勾的模型在最上面）。
    setChatMessages((prev) => [...plans.map((p) => p.record), ...prev]);
    // 发送后保留输入图与提示词在输入框，方便微调后再次检测。
    setChatSending(true);
    try {
      // 单轮检测：每个小组独立，不携带上下文。
      // 限并发跑，避免一次几十张图同时打上游导致突发限流/冷启动（首个请求偶发 401）。
      // 并发在「所有模型的所有小组」上统一排队，而不是每个模型各开 6 条 ——
      // 勾两个模型时后者会把并发翻倍，正好撞上我们想避开的突发限流。
      const CONCURRENCY = 6;
      const queue = plans.flatMap((plan) =>
        plan.record.items.map((it) => ({ plan, item: it }))
      );
      let cursor = 0;
      const runNext = async () => {
        while (cursor < queue.length) {
          const { plan, item } = queue[cursor];
          cursor += 1;
          await runChatItem(plan.record.id, item.id, promptText, {
            image: item.image,
            text: item.text,
            expected: item.expected,
            resultField,
            compare: compareFields,
            modelId: plan.modelId,
          });
        }
      };
      await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, runNext));
    } finally {
      setChatSending(false);
    }
  }, [chatSending, proxyUrl, chatEditor, chatImages, chatTextCases, chatResultField, chatCompareFields, detectTemplates, activeDetectTemplateId, selectedDetectModels, runChatItem]);

  // 检测图片上传/删除/编辑：复用 workspace 的 InputImagesModal / PromptImageEditorModal。
  const appendChatImageFiles = useCallback(async (files) => {
    const incoming = Array.isArray(files) ? files : [];
    if (!incoming.length) return;
    const encoded = await Promise.all(
      incoming.slice(0, MAX_DETECT_IMAGES_PER_BATCH).map((file) => fileToBase64(file))
    );
    const safeEncoded = encoded.filter((item) => typeof item === "string" && item.startsWith("data:image/"));
    if (!safeEncoded.length) return;
    setChatImages((prev) => {
      const base = (Array.isArray(prev) ? prev : []).filter((item) => typeof item === "string" && item);
      return [...base, ...safeEncoded].slice(0, MAX_DETECT_IMAGES_PER_BATCH);
    });
    if (chatImageInputRef.current) chatImageInputRef.current.value = "";
  }, []);

  const removeChatImageAt = useCallback((index = 0) => {
    setChatImages((prev) => {
      const base = (Array.isArray(prev) ? prev : []).filter((item) => typeof item === "string" && item);
      const safeIndex = Math.max(0, Math.min(base.length - 1, Number(index) || 0));
      return base.filter((_, idx) => idx !== safeIndex);
    });
    if (chatImageInputRef.current) chatImageInputRef.current.value = "";
  }, []);

  const confirmChatImageEditor = useCallback((nextImages) => {
    const safeImages = (Array.isArray(nextImages) ? nextImages : [])
      .filter((item) => typeof item === "string" && item.startsWith("data:image/"))
      .slice(0, MAX_DETECT_IMAGES_PER_BATCH);
    setChatImages(safeImages);
    setShowChatImageEditor(false);
    if (chatImageInputRef.current) chatImageInputRef.current.value = "";
  }, []);

  const openChatImageEditor = useCallback((index = 0) => {
    setChatImageEditorIndex(Math.max(0, Number(index) || 0));
    setShowChatImageEditor(true);
  }, []);

  // 选择/取消检测模版：选中后把模版正文回填到输入框作为检测提示词。
  const selectDetectTemplate = useCallback((templateId) => {
    const template = detectTemplates.find((tpl) => tpl.id === templateId);
    if (!template) return;
    if (activeDetectTemplateId === templateId) {
      setActiveDetectTemplateId(null);
      return;
    }
    setActiveDetectTemplateId(templateId);
    chatEditor.resetText(template.body || "");
    // 模版带的字段名回填到内联输入框（之后仍可随时覆盖）。
    setChatResultField(template.resultField || DEFAULT_DETECT_RESULT_FIELD);
  }, [detectTemplates, activeDetectTemplateId, chatEditor]);

  // 编辑当前选中检测模版的正文（把输入框内容存回模版）。
  const saveDetectTemplateBody = useCallback(() => {
    if (!activeDetectTemplateId) return;
    const body = chatEditor.value || "";
    setDetectTemplates((prev) =>
      prev.map((tpl) => (tpl.id === activeDetectTemplateId ? { ...tpl, body } : tpl))
    );
  }, [activeDetectTemplateId, chatEditor]);

  // 打开检测模版编辑器（弹窗改标题/正文）。不 gate 在文件夹上，未选文件夹也能编辑。
  const openDetectTemplateEditor = useCallback((templateId) => {
    const template = detectTemplates.find((tpl) => tpl.id === templateId);
    if (!template) return;
    setEditingDetectTemplateId(template.id);
    setDetectTemplateDraft({
      title: template.title || "",
      body: template.body || "",
      resultField: template.resultField || DEFAULT_DETECT_RESULT_FIELD,
    });
    setShowDetectTemplateModal(true);
  }, [detectTemplates]);

  const saveDetectTemplateDraft = useCallback(() => {
    if (!editingDetectTemplateId) return;
    const title = detectTemplateDraft.title.trim() || editingDetectTemplateId;
    const body = detectTemplateDraft.body || "";
    const resultField = (detectTemplateDraft.resultField || "").trim() || DEFAULT_DETECT_RESULT_FIELD;
    setDetectTemplates((prev) =>
      prev.map((tpl) => (tpl.id === editingDetectTemplateId ? { ...tpl, title, body, resultField } : tpl))
    );
    // 若正在编辑的正是当前选中模版，把正文同步回输入框。
    if (activeDetectTemplateId === editingDetectTemplateId) {
      chatEditor.resetText(body);
    }
    setShowDetectTemplateModal(false);
  }, [detectTemplateDraft, editingDetectTemplateId, activeDetectTemplateId, chatEditor]);

  // 评级作用于单个「输入+输出」小组。
  // autoRated 置 false：人工点过之后要能和机器判定区分开，否则卡片上无从显示、
  // 也无法判断某个评级是不是该被重跑覆盖。
  const rateChatItem = useCallback((recordId, itemId, rating) => {
    setChatMessages((prev) =>
      prev.map((m) =>
        m.id === recordId
          ? {
              ...m,
              folderSyncedAt: null,
              items: m.items.map((it) => (it.id === itemId ? { ...it, rating, autoRated: false } : it)),
            }
          : m
      )
    );
  }, []);

  // 重跑单个小组（确定性单轮，不带上下文）。
  const rerunChatItem = useCallback(
    async (recordId, itemId) => {
      const record = chatMessages.find((m) => m.id === recordId);
      const item = record?.items.find((it) => it.id === itemId);
      if (!record || !item) return;
      if (!proxyUrl.trim()) { setShowSettings(true); return; }
      setChatMessages((prev) =>
        prev.map((m) =>
          m.id === recordId
            ? {
                ...m,
                folderSyncedAt: null,
                items: m.items.map((it) =>
                  it.id === itemId ? { ...it, status: "loading", error: null } : it
                ),
              }
            : m
        )
      );
      // 重跑会覆盖旧评级（含人工覆盖）：重跑本身就是「要一个新结论」。
      // 没重跑的人工覆盖天然保留 —— 除此之外没有别的地方写 rating。
      await runChatItem(recordId, itemId, record.prompt, {
        image: item.image,
        text: item.text,
        expected: item.expected,
        resultField: record.resultField || DEFAULT_DETECT_RESULT_FIELD,
        compare: Array.isArray(record.compareFields) ? record.compareFields : [],
        // 重跑用记录自己快照的模型，不读当前勾选 —— 否则改过选择后重跑一条，
        // 卡头写着 A 模型、结果其实是 B 跑的。
        modelId: record.model || DEFAULT_CHAT_MODEL,
      });
    },
    [chatMessages, proxyUrl, runChatItem]
  );

  // 复用：把整条记录的提示词 + 全部输入图回填到输入框。
  const reuseChatMessage = useCallback(
    (recordId) => {
      const target = chatMessages.find((m) => m.id === recordId);
      if (!target) return;
      chatEditor.resetText(target.prompt || "");
      const items = Array.isArray(target.items) ? target.items : [];
      const imgs = items.map((it) => it.image).filter((img) => typeof img === "string" && img);
      const cases = items
        .filter((it) => typeof it?.text === "string" && it.text)
        .map((it) => ({
          text: it.text,
          expected: it.expected ?? "",
          ...(it.note ? { note: it.note } : {}),
        }));
      const recordCompare = Array.isArray(target.compareFields) ? target.compareFields : [];
      // 两边都还原，并清掉另一边 —— 图片与文本用例互斥。
      if (cases.length) {
        setChatTextCases(cases);
        setChatCompareFields(recordCompare);
        // 带上 compare 外壳，否则复用后「只判 tag」的声明会丢。
        setChatTextCasesRaw(
          JSON.stringify(recordCompare.length ? { compare: recordCompare, items: cases } : cases, null, 2)
        );
        setChatImages([]);
      } else {
        setChatImages(imgs);
        setChatTextCases([]);
        setChatTextCasesRaw("");
        setChatCompareFields([]);
      }
      setActivePage("chat");
      requestAnimationFrame(() => {
        chatInputRef.current?.focus?.({ end: true, preventScroll: true });
      });
    },
    [chatMessages, chatEditor]
  );

  const chatSavingRef = useRef(new Set());

  const deleteChatMessage = useCallback(
    async (id) => {
      const target = chatMessages.find((m) => m.id === id);
      setChatMessages((prev) => prev.filter((m) => m.id !== id));
      chatSavingRef.current.delete(id);
      if (!historyDirHandle || !target) return;
      try {
        const canWrite = await ensureDirectoryPermission(historyDirHandle, true);
        if (!canWrite) {
          setHistoryFolderMsg(t("history.folderWriteDeniedDelete"));
          return;
        }
        const chatRoot = await historyDirHandle.getDirectoryHandle(CHAT_HISTORY_FOLDER_NAME);
        await chatRoot.removeEntry(getChatDirName(target), { recursive: true });
        setHistoryFolderMsg(t("history.deletedLocal", { seq: target.seq }));
      } catch (err) {
        // 文件夹里本来就没有该记录（从未落盘）时 NotFoundError 属正常，忽略。
        if (err?.name !== "NotFoundError") {
          setHistoryFolderMsg(t("history.deleteLocalFailed", { seq: target?.seq || "?", error: localizeRuntimeMessage(err?.message || t("common.unknownError"), t) }));
        }
      }
    },
    [chatMessages, historyDirHandle, t]
  );

  // 对话记录自动落盘：所有小组都不在 loading（已 done/error）且未同步的记录写进 chat-history/。
  useEffect(() => {
    if (!historyDirHandle) return;
    const pending = chatMessages.filter(
      (m) =>
        Array.isArray(m.items) &&
        m.items.length > 0 &&
        m.items.every((it) => it.status !== "loading") &&
        !m.folderSyncedAt &&
        !chatSavingRef.current.has(m.id)
    );
    if (!pending.length) return;
    pending.forEach((m) => chatSavingRef.current.add(m.id));
    (async () => {
      const canWrite = await ensureDirectoryPermission(historyDirHandle, true);
      if (!canWrite) {
        pending.forEach((m) => chatSavingRef.current.delete(m.id));
        return;
      }
      for (const m of pending) {
        try {
          const saved = await saveChatToLocalFolder(historyDirHandle, m);
          setChatMessages((prev) =>
            prev.map((item) => (item.id === m.id ? { ...item, folderSyncedAt: saved.folderSyncedAt } : item))
          );
        } catch {
          // 保留 folderSyncedAt=null，下次重试。
        } finally {
          chatSavingRef.current.delete(m.id);
        }
      }
    })();
  }, [chatMessages, historyDirHandle]);

  // 检测模版自动落盘。
  useEffect(() => {
    if (!historyDirHandle) return;
    (async () => {
      const canWrite = await ensureDirectoryPermission(historyDirHandle, true);
      if (!canWrite) return;
      try {
        await saveDetectionTemplatesToLocalFolder(historyDirHandle, detectTemplates, activeDetectTemplateId);
      } catch {}
    })();
  }, [historyDirHandle, detectTemplates, activeDetectTemplateId]);

  useEffect(() => {
    if (!historyDirHandle) return;
    (async () => {
      const canWrite = await ensureDirectoryPermission(historyDirHandle, true);
      if (!canWrite) return;
      try {
        await saveTemplatesToLocalFolder(historyDirHandle, templates, activeTemplateId);
      } catch {}
    })();
  }, [historyDirHandle, templates, activeTemplateId]);

  useEffect(() => {
    if (!historyDirHandle) return;
    (async () => {
      const canWrite = await ensureDirectoryPermission(historyDirHandle, true);
      if (!canWrite) return;
      try {
        await saveStyleTemplatesToLocalFolder(historyDirHandle, styleTemplates, activeStyleTemplateId);
      } catch {}
    })();
  }, [historyDirHandle, styleTemplates, activeStyleTemplateId]);

  useEffect(() => {
    if (!historyDirHandle) return;
    (async () => {
      const canWrite = await ensureDirectoryPermission(historyDirHandle, true);
      if (!canWrite) return;
      try {
        await saveGptAssistToLocalFolder(
          historyDirHandle,
          gptAssistPrompt,
          styleThemeAssistPrompt,
          gptAssistSendPromptText,
          gptAssistSendPromptImage
        );
      } catch {}
    })();
  }, [historyDirHandle, gptAssistPrompt, styleThemeAssistPrompt, gptAssistSendPromptText, gptAssistSendPromptImage]);

  useEffect(() => {
    if (!historyDirHandle) return;
    (async () => {
      const canWrite = await ensureDirectoryPermission(historyDirHandle, true);
      if (!canWrite) return;
      try {
        await saveAgentSkillToLocalFolder(historyDirHandle, agentSkill, agentPromptCount, agentSendImage);
      } catch {}
    })();
  }, [historyDirHandle, agentSkill, agentPromptCount, agentSendImage]);

  useEffect(() => {
    if (!historyDirHandle) return;
    (async () => {
      const canWrite = await ensureDirectoryPermission(historyDirHandle, true);
      if (!canWrite) return;
      try {
        await saveApiConfigToLocalFolder(historyDirHandle, apiKeys);
      } catch {}
    })();
  }, [historyDirHandle, apiKeys]);

  const visibleTurns = turns.filter((turn) => !hiddenTurnIds.includes(turn.id));
  const activeTurn =
    visibleTurns.find((t) => t.id === activeTurnId) ||
    visibleTurns.filter((t) => t.status === "running" || t.status === "queued").sort((a, b) => a.seq - b.seq)[0] ||
    [...visibleTurns].sort((a, b) => b.seq - a.seq)[0] ||
    null;
  const historyTurns = visibleTurns.filter((t) => !activeTurn || t.id !== activeTurn.id).sort((a, b) => b.seq - a.seq);
  const visibleHistory = historyTurns.slice(0, historyLimit);
  const hasMoreHistory = historyTurns.length > historyLimit;
  const previewGalleryItems = useMemo(
    () => [activeTurn, ...visibleHistory].filter(Boolean).flatMap((turn) => buildTurnPreviewItems(turn)),
    [activeTurn, visibleHistory]
  );
  // 每个检测模版的错误率 = 红标数 / 该模版下总检测数（含未标/绿标）。
  const detectTemplateStats = useMemo(() => {
    const stats = {};
    for (const tpl of detectTemplates) stats[tpl.id] = { total: 0, red: 0, green: 0 };
    for (const m of chatMessages) {
      const key = m.templateId;
      if (!key || !stats[key]) continue;
      for (const it of m.items || []) {
        stats[key].total += 1;
        if (it.rating === "red") stats[key].red += 1;
        else if (it.rating === "green") stats[key].green += 1;
      }
    }
    return stats;
  }, [detectTemplates, chatMessages]);
  // 检测看板汇总：全部检测记录的总数/红/绿/待判 + 运行中，以及当前选中模版单独一列。
  const detectOverview = useMemo(() => {
    const all = { total: 0, red: 0, green: 0, yellow: 0, pending: 0, running: 0 };
    for (const m of chatMessages) {
      for (const it of m.items || []) {
        all.total += 1;
        if (it.status === "loading") all.running += 1;
        if (it.rating === "red") all.red += 1;
        else if (it.rating === "green") all.green += 1;
        else if (it.rating === "yellow") all.yellow += 1;
        else all.pending += 1;
      }
    }
    const activeStat = activeDetectTemplateId
      ? detectTemplateStats[activeDetectTemplateId] || { total: 0, red: 0, green: 0 }
      : null;
    return { all, activeStat };
  }, [chatMessages, activeDetectTemplateId, detectTemplateStats]);
  // 图片与文本用例互斥：一边有内容就禁用另一边（视觉 + handler 都 gate）。
  const imagesEntryDisabled = chatTextCases.length > 0;
  const textsEntryDisabled = chatImages.length > 0;
  // 没指令时 handleChatSend 会静默 return；多一种输入模式后这个死点击更难解释，所以真正 disable。
  const canDetect = !chatSending && !!(chatEditor.value || "").trim();
  const queueCount = visibleTurns.filter((t) => t.status === "queued").length;
  const runningCount = visibleTurns.filter((t) => t.status === "running").length;
  const hasAnySuccess = visibleTurns.some((t) => t.results?.some((r) => r.status === "success" && r.images?.length));
  const folderSupported = supportsFileSystemAccess();
  const templatesEnabled = !!historyDirHandle;
  const composerPromptVariants = getComposerPromptVariants(
    taskMode,
    prompt,
    taskMode === "compare" ? comparePrompts.slice(0, compareCount) : comparePrompts,
    styleThemes
  );
  const hasPromptInput = composerPromptVariants.some((variant) => variant.prompt.trim());
  const hasImageInput = inputImageList.length > 0 || (taskMode === "style" && styleReferenceImages.length > 0);
  const hasPlaceholderInComposer =
    taskMode === "compare"
      ? composerPromptVariants.some((variant) => extractPlaceholderTokens(variant.prompt).length > 0)
      : extractPlaceholderTokens(prompt).length > 0;
  const canRunGptAssist = !gptAssistBusy && !!proxyUrl.trim() && hasPlaceholderInComposer;
  const hasAnyStyleThemeValue = styleThemes.some((item) => typeof item === "string" && item.trim());
  const canRunStyleThemeAssist =
    taskMode === "style" &&
    !styleThemeAssistBusy &&
    !!proxyUrl.trim() &&
    !!styleThemeSeedInput.trim();
  const canGenerate = selectedModels.length > 0 && (hasPromptInput || hasImageInput);
  const inputImageCount = inputImageList.length;
  const inputPrimaryPreview = inputImageList[0] || null;
  const canEditInputImages = inputImageCount > 0;
  const normalizedApiKeys = normalizeApiKeys(apiKeys);
  const normalizedDraftApiKeys = normalizeApiKeys(draftApiKeys);
  const isApiKeyDirty =
    normalizedDraftApiKeys.comet !== normalizedApiKeys.comet ||
    normalizedDraftApiKeys.bailian !== normalizedApiKeys.bailian ||
    normalizedDraftApiKeys.lumina !== normalizedApiKeys.lumina;
  const isGptAssistPromptDirty =
    normalizeGptAssistPrompt(draftGptAssistPrompt) !== normalizeGptAssistPrompt(gptAssistPrompt) ||
    normalizeStyleThemeAssistPrompt(draftStyleThemeAssistPrompt) !== normalizeStyleThemeAssistPrompt(styleThemeAssistPrompt) ||
    normalizeGptAssistFlag(draftGptAssistSendPromptText, DEFAULT_GPT_ASSIST_SEND_PROMPT_TEXT) !== normalizeGptAssistFlag(gptAssistSendPromptText, DEFAULT_GPT_ASSIST_SEND_PROMPT_TEXT) ||
    normalizeGptAssistFlag(draftGptAssistSendPromptImage, DEFAULT_GPT_ASSIST_SEND_PROMPT_IMAGE) !== normalizeGptAssistFlag(gptAssistSendPromptImage, DEFAULT_GPT_ASSIST_SEND_PROMPT_IMAGE);
  const canSaveGptAssistPrompt = !!historyDirHandle;
  const apiKeySaveStateText = isApiKeyDirty
    ? t("common.unsavedChanges")
    : apiKeySavedAt
    ? t("common.savedAt", { time: formatUiTime(apiKeySavedAt, uiLanguage) })
    : t("common.saved");
  const gptAssistSaveStateText = !historyDirHandle
    ? t("history.selectHistoryFolderFirst")
    : isGptAssistPromptDirty
    ? t("common.unsavedChanges")
    : gptAssistSavedAt
    ? t("common.savedAt", { time: formatUiTime(gptAssistSavedAt, uiLanguage) })
    : t("common.saved");

  // 评测：读当前任务文件夹的 eval/，给卡片角标、详情评分面板、Eval tab 用同一份数据。
  const evalData = useEvalData({ rootHandle: historyDirHandle, turns, apiKeys, proxyUrl: proxyUrl.trim(), t });
  const evalContextValue = useMemo(() => ({
    viewForImageKey: evalData.viewForImageKey,
    setHumanScore: evalData.setHumanScore,
    judgeImageKey: evalData.judgeImageKey,
    openCriteriaEditor: (setId) => { evalData.openCriteriaEditor(setId); setActivePage("eval"); },
  }), [evalData.viewForImageKey, evalData.setHumanScore, evalData.judgeImageKey, evalData.openCriteriaEditor]);

  // 开始一轮：评测集里每张参考图一个 turn，和 Enqueue Task 走同一个队列、同样落盘。
  const startEvalRun = useCallback(async ({ cases, variants }) => {
    if (!proxyUrl.trim()) { setShowSettings(true); return; }
    const withImages = [];
    for (const c of cases) {
      const referenceImage = await evalData.readSetImage(c.setId, c.image);
      if (referenceImage) withImages.push({ ...c, referenceImage });
    }
    const queued = buildEvalRunTurns({
      cases: withImages,
      promptVariants: variants,
      modelIds: selectedModels,
      modelCounts,
      startSeq: seqRef.current,
      modelName: (id) => IMAGE_MODELS.find((m) => m.id === id)?.name || id,
      baseTurn: {
        apiBaseUrl: resolveApiBaseUrl(apiBaseUrl),
        apiKeys: normalizeApiKeys(apiKeys),
        groupPlatforms: normalizeGroupPlatforms(groupPlatforms),
        aspectRatio: normalizeAspectRatio(aspectRatio),
        qwenPromptExtend,
        qwenPromptExtendMode,
        proxyUrl: proxyUrl.trim(),
      },
    });
    if (!queued.length) return;
    seqRef.current += queued.length;
    setTurns((prev) => [...[...queued].reverse(), ...prev]);
    evalData.setMessage(t("eval.runQueued", { count: queued.length }));
  }, [proxyUrl, evalData, selectedModels, modelCounts, apiBaseUrl, apiKeys, groupPlatforms, aspectRatio, qwenPromptExtend, qwenPromptExtendMode, t]);

  const openPreviewImage = useCallback((payload) => {
    if (!payload) {
      setPreviewImage(null);
      return;
    }
    // openScore：从评分角标或看板点进来时，直接打开评分面板。normalize 会丢掉这个字段，这里补回去。
    const normalized = { ...normalizePreviewPayload(payload), openScore: !!payload?.openScore };
    if (!normalized.outputSrc) return;
    if (normalized.imageKey) {
      const galleryIndex = previewGalleryItems.findIndex((item) => item.imageKey === normalized.imageKey);
      if (galleryIndex >= 0) {
        setPreviewImage({
          ...normalized,
          galleryItems: previewGalleryItems,
          currentIndex: galleryIndex,
        });
        return;
      }
    }
    setPreviewImage(normalized);
  }, [previewGalleryItems]);

  const addImageToCanvas = useCallback(async (payload) => {
    const raw = typeof payload?.image === "string" ? payload.image.trim() : "";
    // 从文件夹加载的输出图是 blob: 句柄，加进输入区前取回真字节，
    // 这样之后发给模型、再落盘去重都按 data URL 走。
    const image = isObjectUrl(raw) ? await toDataUrl(raw) : raw;
    if (!image || !image.startsWith("data:image/")) return;
    setUploadedInputImages((prev) => {
      const base = (Array.isArray(prev) ? prev : []).filter((item) => typeof item === "string" && item);
      if (base.includes(image)) return base;
      const next = [...base, image].slice(0, MAX_INPUT_IMAGES_PER_BATCH);
      setUploadedImage(next[0] || null);
      setUploadedPreview(next[0] || null);
      return next;
    });
    setActivePage("workspace");
    setHistoryFolderMsg(t("workspace.addedToInput"));
  }, [t]);

  useEffect(() => {
    if (!folderSupported || historyDirHandle || typeof window === "undefined") return;
    if (hasAutoPromptedHistoryFolderRef.current) return;
    hasAutoPromptedHistoryFolderRef.current = true;
    let cancelled = false;
    requestAnimationFrame(() => {
      if (cancelled) return;
      handlePickHistoryFolder({ source: "auto" });
    });
    return () => {
      cancelled = true;
    };
  }, [folderSupported, handlePickHistoryFolder, historyDirHandle]);

  const splitConsoleProps = {
    sourceImage: splitContext.originalImage || splitContext.sourceImage,
    processImage: splitContext.processImage,
    clusterProcessImage: splitContext.clusterProcessImage,
    absorbedProcessImage: splitContext.absorbedProcessImage,
    modelName: splitContext.modelName,
    promptText: splitContext.promptText,
    splitItems: splitContext.items,
    baseItemCount: Array.isArray(splitContext.baseItems) && splitContext.baseItems.length ? splitContext.baseItems.length : splitContext.items.length,
    splitOnRemoved: splitUseRemovedSource,
    selectedItemIds: splitSelectedItemIds,
    enhanceEnabled: splitEnhanceEnabled,
    renderMode: splitRenderMode,
    shapeMode: splitShapeMode,
    groupMode: splitGroupMode,
    canUndo: splitUndoStack.length > 0,
    busy: splitBusy,
    enhancing: splitEnhancing,
    exporting: splitExporting,
    timing: splitTiming,
    statusText: splitStatusText,
    statusTone: splitStatusTone,
    historyRecords: splitHistoryRecords,
    historyDirName,
    historyUpscalingIds: splitHistoryUpscalingIds,
    onToggleSplitSource: toggleSplitSourceMode,
    onResplit: reSplitCurrentImage,
    onSetRenderMode: setSplitRenderModeMode,
    onSetShapeMode: setSplitShapeModeMode,
    onSetGroupMode: setSplitGroupModeMode,
    onSetEnhanceEnabled: setSplitEnhanceMode,
    onToggleSelectItem: toggleSplitItemSelected,
    onMergeSelectedItems: mergeSelectedSplitItems,
    onDeleteItem: deleteSplitItem,
    onUndoDelete: undoDeleteSplitItem,
    onExport: exportSplitItems,
    onExportFiles: exportSplitItemsAsFiles,
    onPreview: openPreviewImage,
    onUploadImageDataUrl: uploadSplitImageFromModal,
    onPickHistoryFolder: () => handlePickHistoryFolder({ source: "manual" }),
    onUpscaleHistory: upscaleSplitHistoryRecord,
  };

  return (
    <I18nContext.Provider value={{ uiLanguage, t }}>
    <EvalScoreContext.Provider value={evalContextValue}>
    <div style={{ ...S.root, fontWeight: uiLanguage === "zh" ? 360 : undefined }}>
      <div style={S.bgGrain} />
      <header style={S.header}>
        <div style={S.logoArea}>
          <div style={S.logoCube}><span style={{ fontSize: 20 }}>◈</span></div>
          <div>
            <h1 style={S.title}>POLYIMAGE</h1>
            <p style={S.subtitle}>{t("header.subtitle")}</p>
          </div>
        </div>
        <div style={S.headerActions}>
          <nav style={S.modeNav}>
            <button
              type="button"
              style={{ ...S.modeTab, ...(activePage === "workspace" && taskMode === "single" ? S.modeTabActive : null) }}
              onClick={() => {
                setActivePage("workspace");
                setTaskMode("single");
              }}
            >
              {t("nav.single")}
            </button>
            <button
              type="button"
              style={{ ...S.modeTab, ...(activePage === "workspace" && taskMode === "compare" ? S.modeTabActive : null) }}
              onClick={() => {
                setActivePage("workspace");
                setTaskMode("compare");
              }}
            >
              {t("nav.compare")}
            </button>
            <button
              type="button"
              style={{ ...S.modeTab, ...(activePage === "workspace" && taskMode === "style" ? S.modeTabActive : null) }}
              onClick={() => {
                setActivePage("workspace");
                setTaskMode("style");
              }}
            >
              {t("nav.style")}
            </button>
            <button
              type="button"
              style={{ ...S.modeTab, ...(activePage === "split" ? S.modeTabActive : null) }}
              onClick={() => {
                setSplitGroupMode("cluster");
                setActivePage("split");
              }}
            >
              {t("nav.split")}
            </button>
            <button
              type="button"
              style={{ ...S.modeTab, ...(activePage === "chat" ? S.modeTabActive : null) }}
              onClick={() => setActivePage("chat")}
            >
              {t("nav.chat")}
            </button>
            <button
              type="button"
              style={{ ...S.modeTab, ...(activePage === "eval" ? S.modeTabActive : null) }}
              onClick={() => setActivePage("eval")}
            >
              {t("nav.eval")}
            </button>
            {SHOW_CANVAS_TAB && (
              <button
                type="button"
                style={{ ...S.modeTab, ...(activePage === "canvas" ? S.modeTabActive : null) }}
                onClick={() => setActivePage("canvas")}
              >
                {t("nav.canvas")}
              </button>
            )}
          </nav>
          <div style={S.apiSwitchWrap}>
            <button
              type="button"
              style={{ ...S.apiSwitchBtn, ...(activePage === "help" ? S.apiSwitchBtnActive : null) }}
              onClick={() => setActivePage("help")}
            >
              {t("nav.help")}
            </button>
          </div>
          <div style={S.apiSwitchWrap}>
            <button
              type="button"
              style={{ ...S.apiSwitchBtn, ...(showGptAssistModal ? S.apiSwitchBtnActive : null) }}
              onClick={() => {
                setDraftGptAssistPrompt(gptAssistPrompt);
                setDraftGptAssistSendPromptText(gptAssistSendPromptText);
                setDraftGptAssistSendPromptImage(gptAssistSendPromptImage);
                setDraftStyleThemeAssistPrompt(styleThemeAssistPrompt);
                setShowGptAssistModal(true);
              }}
            >
              {t("nav.gptPrompt")}
            </button>
          </div>
          <div style={S.apiSwitchWrap}>
            <button
              type="button"
              style={{ ...S.apiSwitchBtn, ...(showApiModal ? S.apiSwitchBtnActive : null) }}
              onClick={() => {
                setDraftApiKeys(normalizeApiKeys(apiKeys));
                setShowApiModal(true);
              }}
            >
              {t("nav.api")}
            </button>
          </div>
          <button style={S.settingsBtn} onClick={() => setShowSettings(true)}>⚙</button>
        </div>
      </header>

      <main style={
        activePage === "canvas"
          ? { ...S.main, maxWidth: "min(1760px, calc(100vw - 28px))", padding: "18px 14px 44px" }
          : activePage === "split"
            ? { ...S.main, maxWidth: "min(1280px, calc(100vw - 28px))", padding: "18px 14px 44px" }
            : S.main
      }>
        <div style={activePage === "help" ? undefined : { display: "none" }}>
          <HelpPage />
        </div>
        <div style={activePage === "canvas" ? { position: "relative" } : { display: "none" }}>
          <CanvasPage
            visible={activePage === "canvas"}
            turns={turns}
            activeTurnId={activeTurnId}
            externalImportQueue={canvasImportQueue}
            templates={templates}
            styleTemplates={styleTemplates}
            historyDirHandle={historyDirHandle}
            historyDirName={historyDirName}
            onPickHistoryFolder={handlePickHistoryFolder}
            selectedModels={selectedModels}
            apiKeys={apiKeys}
            apiBaseUrl={apiBaseUrl}
            proxyUrl={proxyUrl}
            aspectRatio={aspectRatio}
            qwenPromptExtend={qwenPromptExtend}
            qwenPromptExtendMode={qwenPromptExtendMode}
            onOpenSplitNode={openSplitModalForCanvasNode}
          />
        </div>
        <div style={activePage === "split" ? undefined : { display: "none" }}>
          <SpriteSplitModal
            show={activePage === "split"}
            embedded
            onClose={() => setActivePage("workspace")}
            {...splitConsoleProps}
          />
        </div>
        {activePage === "eval" && (
          <EvalPage
            ev={evalData}
            folderName={historyDirName}
            onPickFolder={() => handlePickHistoryFolder({ source: "manual" })}
            // 重新读取：turn 文件夹也要重读，脚本或其他窗口新写进来的轮次才会出现在看板上。
            onReload={async () => { if (historyDirHandle) await loadHistoryFromFolder(historyDirHandle); await evalData.reload(); }}
            selectedModels={selectedModels}
            comparePrompts={comparePrompts.slice(0, compareCount)}
            singlePrompt={prompt || ""}
            onStartRun={startEvalRun}
            onOpenImage={(row) => openPreviewImage({
              imageKey: row.imageKey,
              outputSrc: row.entry.image,
              inputSrc: row.entry.turn.referenceImage || "",
              modelName: row.entry.modelName,
              promptText: row.entry.promptText,
              promptKey: row.entry.promptKey,
              promptLabel: row.entry.promptLabel,
              openScore: true,
            })}
          />
        )}
        <div style={activePage === "chat" ? undefined : { display: "none" }}>
          {/* 输入区：左侧检测指令输入框（复用 workspace 输入框样式），右侧检测模版面板 */}
          <section style={{ marginBottom: 24 }}>
            <div style={S.inputGrid}>
              <div style={{ minWidth: 0 }}>
                <div style={S.promptHead}>
                  <label style={{ ...S.label, marginBottom: 0 }}>{t("chat.placeholder")}</label>
                  <div style={S.promptHeadActions}>
                    {activeDetectTemplateId && (
                      <button
                        type="button"
                        style={{ ...S.zipBtn, padding: "6px 12px", fontSize: 12 }}
                        onClick={saveDetectTemplateBody}
                      >
                        {t("detect.saveTemplateBody")}
                      </button>
                    )}
                  </div>
                </div>
                <TokenPromptInput
                  value={chatEditor.value}
                  onChange={(next) => chatEditor.setText(next)}
                  onKeyDown={chatEditor.handleKeyDown}
                  editorRef={chatInputRef}
                  placeholder={t("chat.placeholder")}
                  rows={4}
                />
                {/* 比对字段名内联可改：模版编辑器 gate 在历史文件夹上，
                    只放那里会让没连文件夹的人卡在默认 result。 */}
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 8 }}>
                  <label style={{ ...S.uploadPairTopLabel, whiteSpace: "nowrap" }}>
                    {t("detect.resultFieldLabel")}
                  </label>
                  <input
                    style={{ ...S.proxyInput, width: 160, marginBottom: 0, padding: "6px 10px", fontSize: 12 }}
                    value={chatResultField}
                    onChange={(event) => setChatResultField(event.target.value)}
                    placeholder={DEFAULT_DETECT_RESULT_FIELD}
                  />
                  <span style={{ ...S.uploadPairTopLabel, textTransform: "none", letterSpacing: 0 }}>
                    {t("detect.resultFieldInlineHint")}
                  </span>
                </div>
              </div>
              {/* 上下两个互斥入口：上=批量图片，下=批量文本用例。
                  两个都保持可见、一亮一灰，互斥才读得出来是设计而不是 bug；
                  body 压到 48px 好让整列高度对齐左边 rows={4} 的指令输入框。 */}
              <div style={{ ...S.refColumn, gap: 10 }}>
                <div>
                  <div style={S.uploadPairTopLabel}>
                    {t("detect.images")} ({chatImages.length}/{MAX_DETECT_IMAGES_PER_BATCH})
                  </div>
                  <div
                    style={{ ...S.uploadPairBox, ...(imagesEntryDisabled ? S.templateItemDisabled : null) }}
                    role="button"
                    tabIndex={imagesEntryDisabled ? -1 : 0}
                    aria-disabled={imagesEntryDisabled}
                    title={imagesEntryDisabled ? t("detect.exclusiveTextsBusy") : undefined}
                    onClick={() => {
                      // 变灰了还能打开文件选择器，比没有禁用态更糟 —— handler 也要 gate。
                      if (imagesEntryDisabled) return;
                      chatImageInputRef.current?.click();
                    }}
                    onKeyDown={(event) => {
                      if (imagesEntryDisabled) return;
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        chatImageInputRef.current?.click();
                      }
                    }}
                  >
                    {chatImages.length > 0 && <span style={S.inputCountBadge}>{chatImages.length}</span>}
                    {chatImages.length > 0 && (
                      <button
                        type="button"
                        style={S.inputEditBtn}
                        onClick={(event) => {
                          event.stopPropagation();
                          setShowChatImageModal(true);
                        }}
                      >
                        {t("common.edit")}
                      </button>
                    )}
                    {chatImages.length > 0 && (
                      <button
                        type="button"
                        style={S.inputClearBtn}
                        onClick={(event) => {
                          event.stopPropagation();
                          setChatImages([]);
                        }}
                        title={t("chat.clearImages")}
                      >
                        ✕
                      </button>
                    )}
                    <div style={{ ...S.uploadPairBody, minHeight: 48 }}>
                      {chatImages[0] ? (
                        <img src={chatImages[0]} alt="Input" style={{ ...S.uploadPairMainThumb, height: 48 }} />
                      ) : (
                        <div style={{ ...S.inputImagesEmpty, minHeight: 48 }}>+</div>
                      )}
                    </div>
                  </div>
                </div>

                <div>
                  <div style={S.uploadPairTopLabel}>
                    {t("detect.texts")} ({chatTextCases.length}/{MAX_DETECT_TEXT_CASES})
                  </div>
                  <div
                    style={{ ...S.uploadPairBox, ...(textsEntryDisabled ? S.templateItemDisabled : null) }}
                    role="button"
                    tabIndex={textsEntryDisabled ? -1 : 0}
                    aria-disabled={textsEntryDisabled}
                    title={textsEntryDisabled ? t("detect.exclusiveImagesBusy") : undefined}
                    onClick={() => {
                      if (textsEntryDisabled) return;
                      setShowChatTextModal(true);
                    }}
                    onKeyDown={(event) => {
                      if (textsEntryDisabled) return;
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        setShowChatTextModal(true);
                      }
                    }}
                  >
                    {chatTextCases.length > 0 && <span style={S.inputCountBadge}>{chatTextCases.length}</span>}
                    {chatTextCases.length > 0 && (
                      <button
                        type="button"
                        style={S.inputClearBtn}
                        onClick={(event) => {
                          event.stopPropagation();
                          setChatTextCases([]);
                          setChatTextCasesRaw("");
                        }}
                        title={t("detect.clearTexts")}
                      >
                        ✕
                      </button>
                    )}
                    <div style={{ ...S.uploadPairBody, minHeight: 48, padding: chatTextCases.length ? "6px 8px" : 0 }}>
                      {chatTextCases.length ? (
                        <div
                          style={{
                            fontFamily: mono,
                            fontSize: 10,
                            lineHeight: 1.4,
                            color: "#a1a1aa",
                            display: "-webkit-box",
                            WebkitLineClamp: 2,
                            WebkitBoxOrient: "vertical",
                            overflow: "hidden",
                            // 右下角是清除按钮、右上角是条数角标，给预览文字让出位置。
                            paddingRight: 28,
                          }}
                        >
                          {chatTextCases[0].text}
                        </div>
                      ) : (
                        <div style={{ ...S.inputImagesEmpty, minHeight: 48 }}>+</div>
                      )}
                    </div>
                  </div>
                </div>

                <input
                  ref={chatImageInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  style={{ display: "none" }}
                  onChange={async (event) => {
                    const files = Array.from(event.target.files || []);
                    if (files.length) await appendChatImageFiles(files);
                    event.target.value = "";
                  }}
                />
              </div>
            </div>
          </section>

          {/* 模型行 + 统计看板（左） 与 模版面板（右） */}
          <section style={{ marginBottom: 24 }}>
            <div style={S.modelTemplateGrid}>
              <div style={S.modelsPanel}>
                <div style={S.modelsHeadRow}>
                  <label style={{ ...S.label, marginBottom: 0 }}>
                    {t("workspace.models")}{" "}
                    <span style={{ color: "#888", fontWeight: 400 }}>
                      ({selectedDetectModels.length}/{DETECT_MODELS.length})
                    </span>
                  </label>
                  <span style={{ fontFamily: mono, fontSize: 11, color: "#71717a" }}>
                    {t("detect.modelsHint")}
                  </span>
                </div>
                {/* 检测模型多选：勾两个就把同一批用例各跑一遍，结果并排成两张卡做对比。
                    没配 Key 的模型照常可勾（点了会在小组上报缺 Key），但 chip 上灰一点做提示。 */}
                <div style={{ display: "grid", gridTemplateColumns: `repeat(${DETECT_MODELS.length}, minmax(0, 1fr))`, gap: 8, marginTop: 4 }}>
                  {DETECT_MODELS.map((model) => {
                    const selected = selectedDetectModels.includes(model.id);
                    const hasKey = !!getApiKeyForPlatform(apiKeys, model.platform);
                    // 最后一个不让取消：一个都不勾的话点检测什么也不会发生。
                    const isLastSelected = selected && selectedDetectModels.length === 1;
                    return (
                      <button
                        key={model.id}
                        type="button"
                        onClick={() =>
                          setSelectedDetectModels((prev) => {
                            const base = normalizeSelectedDetectModels(prev);
                            if (!base.includes(model.id)) return [...base, model.id];
                            if (base.length === 1) return base;
                            return base.filter((id) => id !== model.id);
                          })
                        }
                        disabled={isLastSelected}
                        title={
                          hasKey
                            ? `${model.name} · ${model.platform}${model.vision ? "" : ` · ${t("detect.modelTextOnly")}`}`
                            : t("detect.missingPlatformKey", { platform: model.platform })
                        }
                        style={{
                          ...S.modelChip,
                          background: selected ? "rgba(255,255,255,0.12)" : "rgba(255,255,255,0.03)",
                          borderColor: selected ? "#facc15" : "rgba(255,255,255,0.08)",
                          cursor: isLastSelected ? "default" : "pointer",
                          opacity: hasKey ? 1 : 0.55,
                        }}
                      >
                        <span style={{ ...S.chipName, maxWidth: "none" }} title={model.name}>
                          {model.shortName || model.name}
                        </span>
                        {!model.vision && (
                          <span style={{ fontFamily: mono, fontSize: 9, color: "#a1a1aa", marginLeft: 4 }}>
                            T
                          </span>
                        )}
                        {selected && <span style={S.check}>✓</span>}
                      </button>
                    );
                  })}
                </div>
                {/* 勾了无视觉通道的模型又传了图：请求会被跳过，提前讲清楚。 */}
                {chatImages.length > 0 &&
                selectedDetectModels.some((id) => getDetectModel(id)?.vision === false) ? (
                  <p style={{ fontFamily: mono, fontSize: 11, color: "#fbbf24", marginTop: 6, lineHeight: 1.5 }}>
                    {t("detect.visionWarning", {
                      models: selectedDetectModels
                        .map((id) => getDetectModel(id))
                        .filter((m) => m && !m.vision)
                        .map((m) => m.shortName || m.name)
                        .join(", "),
                    })}
                  </p>
                ) : null}
                {/* 统计看板：填满模型行下方的空白 */}
                <div style={{ display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", gap: 8, marginTop: 4 }}>
                  {[
                    { label: t("detect.statTotal"), value: detectOverview.all.total, color: "#e4e4e7" },
                    { label: t("detect.statGreen"), value: detectOverview.all.green, color: "#86efac" },
                    { label: t("detect.statRed"), value: detectOverview.all.red, color: "#fca5a5" },
                    { label: t("detect.statYellow"), value: detectOverview.all.yellow, color: "#fde047" },
                    { label: t("detect.statPending"), value: detectOverview.all.pending, color: "#a1a1aa" },
                  ].map((cell) => (
                    <div key={cell.label} style={{ border: "1px solid rgba(255,255,255,0.07)", borderRadius: 8, padding: "10px 12px", background: "rgba(255,255,255,0.02)" }}>
                      <div style={{ fontFamily: mono, fontSize: 22, fontWeight: 700, color: cell.color, lineHeight: 1.1 }}>{cell.value}</div>
                      <div style={{ fontFamily: mono, fontSize: 10, letterSpacing: 1, textTransform: "uppercase", color: "#71717a", marginTop: 4 }}>{cell.label}</div>
                    </div>
                  ))}
                </div>
                <div style={{ ...S.imageSizePanel, marginTop: "auto" }}>
                  {(() => {
                    const rated = detectOverview.all.red + detectOverview.all.green;
                    const overallRate = rated ? Math.round((detectOverview.all.red / rated) * 100) : null;
                    return (
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                        <span style={{ fontFamily: mono, fontSize: 12, color: "#a1a1aa" }}>
                          {t("detect.overallRate")}: {overallRate === null ? "—" : `${overallRate}% (${detectOverview.all.red}/${rated})`}
                        </span>
                        {detectOverview.activeStat && (
                          <span style={{ fontFamily: mono, fontSize: 12, color: "#a1a1aa" }}>
                            {t("detect.activeTemplate")}: {(() => {
                              const s = detectOverview.activeStat;
                              const r = s.total ? Math.round((s.red / s.total) * 100) : null;
                              return r === null ? "—" : `${r}% (${s.red}/${s.total})`;
                            })()}
                          </span>
                        )}
                      </div>
                    );
                  })()}
                </div>
              </div>
              <aside style={S.templatePanel}>
                <div style={S.templatePanelHead}>
                  <label style={{ ...S.label, marginBottom: 0 }}>{t("detect.templates")}</label>
                </div>
                <div style={S.templateList}>
                  {detectTemplates.map((tpl) => {
                    const stat = detectTemplateStats[tpl.id] || { total: 0, red: 0 };
                    const rate = stat.total ? Math.round((stat.red / stat.total) * 100) : null;
                    const active = activeDetectTemplateId === tpl.id;
                    return (
                      <div
                        key={tpl.id}
                        onClick={() => selectDetectTemplate(tpl.id)}
                        title={tpl.body ? tpl.body.slice(0, 120) : t("detect.emptyTemplate")}
                        style={{ ...S.templateItem, ...(active ? S.templateItemActive : null) }}
                      >
                        <span style={S.templateItemTitle}>{tpl.title}</span>
                        <span style={S.templateActions}>
                          <span style={{ fontFamily: mono, fontSize: 10, color: rate === null ? "#52525b" : rate > 0 ? "#fca5a5" : "#86efac", flexShrink: 0 }}>
                            {rate === null ? "—" : `${rate}%`}
                          </span>
                          <button
                            type="button"
                            style={S.templateEditBtn}
                            onClick={(event) => {
                              event.stopPropagation();
                              openDetectTemplateEditor(tpl.id);
                            }}
                            title={t("template.edit")}
                          >
                            ✎
                          </button>
                        </span>
                      </div>
                    );
                  })}
                </div>
                <p style={{ fontFamily: mono, fontSize: 11, color: "#71717a", marginTop: 10, lineHeight: 1.5 }}>
                  {t("detect.templateHint")}
                </p>
              </aside>
            </div>
          </section>

          {/* 检测触发按钮 */}
          <div style={S.genRow}>
            <button
              style={{ ...S.genBtn, opacity: canDetect ? 1 : 0.5, cursor: canDetect ? "pointer" : "not-allowed" }}
              disabled={!canDetect}
              onClick={handleChatSend}
            >
              {chatSending
                ? <span style={{ display: "flex", alignItems: "center", gap: 8 }}><span style={S.btnSpin} /> {t("chat.thinking")}</span>
                : chatTextCases.length > 1
                ? t("detect.runBatchTexts", { count: chatTextCases.length })
                : chatImages.length > 1
                ? t("detect.runBatch", { count: chatImages.length })
                : t("chat.send")}
            </button>
          </div>

          {/* 检测结果卡片 */}
          <div>
            {chatMessages.map((message) => (
              <ChatMessageCard
                key={message.id}
                record={message}
                onRateItem={rateChatItem}
                onRerunItem={rerunChatItem}
                onReuse={reuseChatMessage}
                onDelete={deleteChatMessage}
              />
            ))}
          </div>
        </div>
        <div style={activePage === "workspace" ? undefined : { display: "none" }}>
        <section ref={composerSectionRef} style={{ marginBottom: 24 }}>
          <div style={taskMode === "style" ? S.inputGridStyle : S.inputGrid}>
            <div>
              <div style={S.promptHead}>
                <label style={{ ...S.label, marginBottom: 0 }}>{taskMode === "compare" ? t("workspace.prompts") : t("workspace.prompt")}</label>
                <div style={S.promptHeadActions}>
                  {taskMode === "compare" && <span style={S.inputHint}>{t("workspace.compareHint")}</span>}
                  {taskMode === "compare" && (
                    <button
                      type="button"
                      style={S.placeholderBtn}
                      onClick={pasteComparePromptsJson}
                      title={t("workspace.pastePromptsJson")}
                    >
                      {"{ }"}
                    </button>
                  )}
                  <button
                    type="button"
                    style={S.placeholderBtn}
                    onClick={insertPlaceholderChip}
                    title={t("template.insertPlaceholder")}
                  >
                    【】
                  </button>
                  <button
                    type="button"
                    style={{ ...S.gptAssistBtn, opacity: canRunGptAssist ? 1 : 0.5, cursor: canRunGptAssist ? "pointer" : "not-allowed" }}
                    onClick={runGptAssist}
                    disabled={!canRunGptAssist}
                    title={hasPlaceholderInComposer ? t("workspace.rewriteByGpt") : t("workspace.noPlaceholder")}
                  >
                    👤
                  </button>
                </div>
              </div>
              {taskMode === "compare" ? (
                <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.min(compareCount, 2)}, minmax(0, 1fr))`, gap: 12 }}>
                  {Array.from({ length: compareCount }, (_, i) => {
                    const placeholderKeys = ["workspace.promptAPlaceholder", "workspace.promptBPlaceholder", "workspace.promptCPlaceholder", "workspace.promptDPlaceholder", "workspace.promptEPlaceholder", "workspace.promptFPlaceholder", "workspace.promptGPlaceholder", "workspace.promptHPlaceholder", "workspace.promptIPlaceholder", "workspace.promptJPlaceholder", "workspace.promptKPlaceholder", "workspace.promptLPlaceholder"];
                    return (
                      <div key={i} style={{ position: "relative" }}>
                        {compareCount > 2 && (
                          <button
                            type="button"
                            onClick={() => {
                              for (let j = i; j < compareCount - 1; j++) {
                                compareEditors[j].resetText(comparePrompts[j + 1] || "");
                              }
                              compareEditors[compareCount - 1].resetText("");
                              setCompareCount((c) => c - 1);
                            }}
                            style={{ position: "absolute", top: 6, right: 6, zIndex: 4, width: 18, height: 18, borderRadius: 9, background: "rgba(0,0,0,0.55)", border: "1px solid rgba(255,255,255,0.15)", color: "#fff", fontSize: 11, lineHeight: "16px", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", padding: 0 }}
                            title="Remove"
                          >
                            ×
                          </button>
                        )}
                        <TokenPromptInput
                          value={comparePrompts[i]}
                          onChange={(next) => updateComparePrompt(i, next)}
                          onKeyDown={compareEditors[i].handleKeyDown}
                          onFocus={() => { activePromptFieldRef.current = i; }}
                          editorRef={compareInputRefs[i]}
                          placeholder={t(placeholderKeys[i])}
                          rows={4}
                        />
                      </div>
                    );
                  })}
                  {compareCount < MAX_COMPARE_PROMPTS && (
                    <button
                      type="button"
                      onClick={() => setCompareCount((c) => Math.min(MAX_COMPARE_PROMPTS, c + 2))}
                      style={{ gridColumn: "1 / -1", display: "flex", alignItems: "center", justifyContent: "center", height: 32, borderRadius: 8, border: "1px dashed rgba(255,255,255,0.18)", background: "rgba(255,255,255,0.02)", color: "rgba(255,255,255,0.35)", fontSize: 20, lineHeight: 1, cursor: "pointer", transition: "border-color 0.15s, color 0.15s" }}
                      onMouseEnter={(e) => { e.currentTarget.style.borderColor = "rgba(255,255,255,0.4)"; e.currentTarget.style.color = "rgba(255,255,255,0.7)"; }}
                      onMouseLeave={(e) => { e.currentTarget.style.borderColor = "rgba(255,255,255,0.18)"; e.currentTarget.style.color = "rgba(255,255,255,0.35)"; }}
                    >
                      +
                    </button>
                  )}
                  {comparePasteMsg && (
                    <div style={{ ...S.inputHint, gridColumn: "1 / -1", color: "rgba(255,255,255,0.55)" }}>{comparePasteMsg}</div>
                  )}
                </div>
              ) : (
                <TokenPromptInput
                  value={prompt}
                  onChange={(next) => promptEditor.setText(next)}
                  onKeyDown={promptEditor.handleKeyDown}
                  onFocus={() => { activePromptFieldRef.current = "single"; }}
                  editorRef={promptInputRef}
                  placeholder={t("workspace.promptPlaceholder")}
                  rows={4}
                />
              )}
            </div>
            <div style={S.refColumn}>
              {taskMode === "style" ? (
                <>
                  <div style={S.uploadPairRow}>
                    <div style={S.uploadPairCol}>
                      <div style={S.uploadPairTopLabel}>{t("workspace.reference")} ({styleImageList.length}/{MAX_STYLE_REFERENCE_IMAGES})</div>
                      <button type="button" style={S.uploadPairBox} onClick={() => setShowStyleReferenceModal(true)}>
                        <div style={S.inputImagesGrid}>
                          {Array.from({ length: MAX_STYLE_REFERENCE_IMAGES }, (_, index) => {
                            const image = styleImageList[index];
                            return image ? (
                              <div key={`style-image-slot-${index}`} style={S.inputImagesCell}>
                                <img src={image} alt={`Reference ${index + 1}`} style={S.inputImagesThumb} />
                              </div>
                            ) : (
                              <div key={`style-empty-slot-${index}`} style={S.inputImagesEmpty}>
                                +
                              </div>
                            );
                          })}
                        </div>
                      </button>
                    </div>
                    <div style={S.uploadPairCol}>
                      <div style={S.uploadPairTopLabel}>{t("workspace.input")}</div>
                      <div
                        style={S.uploadPairBox}
                        role="button"
                        tabIndex={0}
                        onClick={() => fileRef.current?.click()}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            fileRef.current?.click();
                          }
                        }}
                      >
                        {inputImageCount > 0 && <span style={S.inputCountBadge}>{inputImageCount}</span>}
                        {canEditInputImages && (
                          <button
                            type="button"
                            style={S.inputEditBtn}
                            onClick={(event) => {
                              event.stopPropagation();
                              setShowInputImageModal(true);
                            }}
                          >
                            {t("common.edit")}
                          </button>
                        )}
                        {canEditInputImages && (
                          <button
                            type="button"
                            style={S.inputDrawBtn}
                            onClick={(event) => {
                              event.stopPropagation();
                              openInputImageEditor(0);
                            }}
                            title={t("imageEditor.title")}
                          >
                            ✎
                          </button>
                        )}
                        <div style={S.uploadPairBody}>
                          {inputPrimaryPreview ? (
                            <img src={inputPrimaryPreview} alt="Input" style={S.uploadPairMainThumb} />
                          ) : (
                            <div style={S.inputImagesEmpty}>+</div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <label style={S.label}>{t("workspace.referenceImage")}</label>
                  {inputPrimaryPreview ? (
                    <div
                      style={S.uploadedBox}
                      role="button"
                      tabIndex={0}
                      onClick={() => fileRef.current?.click()}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          fileRef.current?.click();
                        }
                      }}
                    >
                      {inputImageCount > 0 && <span style={S.inputCountBadge}>{inputImageCount}</span>}
                      {canEditInputImages && (
                        <button
                          type="button"
                          style={S.inputEditBtn}
                          onClick={(event) => {
                            event.stopPropagation();
                            setShowInputImageModal(true);
                          }}
                        >
                          {t("common.edit")}
                        </button>
                      )}
                      {canEditInputImages && (
                        <button
                          type="button"
                          style={S.inputDrawBtn}
                          onClick={(event) => {
                            event.stopPropagation();
                            openInputImageEditor(0);
                          }}
                          title={t("imageEditor.title")}
                        >
                          ✎
                        </button>
                      )}
                      <img src={inputPrimaryPreview} alt="Ref" style={S.uploadedThumb} />
                      <button
                        type="button"
                        style={S.removeBtn}
                        onClick={(event) => {
                          event.stopPropagation();
                          removeImage();
                        }}
                      >
                        ✕
                      </button>
                    </div>
                  ) : (
                    <button type="button" style={S.dropZone} onClick={() => fileRef.current?.click()}>
                      <span style={{ fontSize: 28, opacity: 0.4 }}>+</span>
                      <span style={{ fontSize: 12, color: "#888", marginTop: 4 }}>{t("common.upload")}</span>
                    </button>
                  )}
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={async (event) => {
                      const files = Array.from(event.target.files || []);
                      if (files.length) await appendInputImageFiles(files);
                      event.target.value = "";
                    }}
                    style={{ display: "none" }}
                  />
                </>
              )}
              {taskMode === "style" && (
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={async (event) => {
                    const files = Array.from(event.target.files || []);
                    if (files.length) await appendInputImageFiles(files);
                    event.target.value = "";
                  }}
                  style={{ display: "none" }}
                />
              )}
            </div>
          </div>
        </section>

        <section style={{ marginBottom: 24 }}>
          <div style={taskMode === "style" ? S.modelTemplateGridStyle : S.modelTemplateGrid}>
            <div style={{ ...S.modelsPanel, ...(taskMode === "style" ? S.modelsPanelStyle : null) }}>
              <div style={S.modelsHeadRow}>
                <label style={{ ...S.label, marginBottom: 0 }}>
                  {t("workspace.models")} <span style={{ color: "#888", fontWeight: 400 }}>({selectedModels.length}/{taskMode === "style" ? 1 : 6})</span>
                </label>
                <button style={S.syncBtn} onClick={syncSelectedCounts} disabled={!selectedModels.length}>
                  {t("workspace.syncCount")}
                </button>
              </div>
              <div style={taskMode === "style" ? S.modelGridStyle : S.modelGrid}>
                {IMAGE_MODEL_ROWS.map((row, rowIndex) => (
                  <div
                    key={`model-row-${rowIndex + 1}`}
                    style={{ ...S.modelGridRow, gridTemplateColumns: `repeat(${row.length}, minmax(0, 1fr))` }}
                  >
                    {row.map((m) => (
                      <ModelChip
                        key={m.id}
                        model={m}
                        selected={selectedModels.includes(m.id)}
                        onToggle={toggleModel}
                        disabled={taskMode === "style" ? selectedModels.length >= 1 : selectedModels.length >= 6}
                        count={modelCounts[m.id] || 1}
                        onCountChange={setModelCount}
                        styleMode={taskMode === "style"}
                      />
                    ))}
                  </div>
                ))}
              </div>
              <div style={S.imageSizePanel}>
                <div style={S.imageSizeHeadRow}>
                  <label style={{ ...S.label, marginBottom: 0 }}>{t("workspace.imageRatio")}</label>
                  <label style={S.promptExtendToggle}>
                    <input
                      type="checkbox"
                      checked={qwenPromptExtend}
                      onChange={(event) => setQwenPromptExtend(event.target.checked)}
                    />
                    <span>{t("workspace.qwenPromptExtend")}</span>
                  </label>
                  <select
                    value={qwenPromptExtendMode}
                    onChange={(event) => setQwenPromptExtendMode(event.target.value)}
                    style={S.promptExtendModeSelect}
                    disabled={!qwenPromptExtend}
                    title={t("workspace.qwenPromptExtendMode")}
                  >
                    <option value="direct">DPE</option>
                    <option value="agent">APE</option>
                  </select>
                </div>
                <div style={S.imageSizeGroup}>
                  <div style={S.imageSizeBtnRow}>
                    {ASPECT_RATIO_OPTIONS.map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        style={{ ...S.imageSizeBtn, ...(aspectRatio === option.value ? S.imageSizeBtnActive : null) }}
                        onClick={() => setAspectRatio(option.value)}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
            <aside style={S.templatePanel}>
              <div style={S.templatePanelHead}>
                <label style={{ ...S.label, marginBottom: 0 }}>{taskMode === "style" ? t("workspace.styleTemplates") : t("workspace.templates")}</label>
              </div>
              {taskMode === "style" ? (
                <>
                  <div style={S.styleTemplateList}>
                    {styleTemplates.map((item) => (
                      <div
                        key={item.id}
                        style={{
                          ...S.templateItem,
                          ...(item.id === activeStyleTemplateId ? S.templateItemActive : null),
                          ...(!templatesEnabled ? S.templateItemDisabled : null),
                        }}
                      onClick={() => {
                        if (!templatesEnabled) return;
                        selectStyleTemplateUsage(item.id);
                      }}
                    >
                        <span style={S.templateItemTitle}>{getLocalizedTemplateTitle(item.title, item.id, uiLanguage, true)}</span>
                        <span style={S.templateActions}>
                          <button
                            type="button"
                            style={S.templateEditBtn}
                            disabled={!templatesEnabled}
                            onClick={(event) => {
                              event.stopPropagation();
                            if (!templatesEnabled) return;
                            openStyleTemplateEditor(item.id);
                          }}
                          title={t("template.editStyle")}
                        >
                            ✎
                          </button>
                        </span>
                      </div>
                    ))}
                  </div>
                  <div style={S.styleThemesPanel}>
                    <div style={S.styleThemesHeadRow}>
                      <label style={{ ...S.label, marginBottom: 0 }}>{t("workspace.themes")}</label>
                      <button
                        type="button"
                        style={{ ...S.zipBtn, padding: "6px 10px", fontSize: 11, opacity: hasAnyStyleThemeValue ? 1 : 0.5, cursor: hasAnyStyleThemeValue ? "pointer" : "not-allowed" }}
                        onClick={clearAllStyleThemes}
                        disabled={!hasAnyStyleThemeValue}
                      >
                        {t("workspace.clearAll")}
                      </button>
                    </div>
                    <div style={S.styleThemeAssistRow}>
                      <input
                        style={S.styleThemeAssistInput}
                        value={styleThemeSeedInput}
                        onChange={(event) => setStyleThemeSeedInput(event.target.value)}
                        placeholder={t("workspace.themeSeedPlaceholder")}
                      />
                      <button
                        type="button"
                        style={{ ...S.apiSaveBtn, padding: "0 12px", height: 30, opacity: canRunStyleThemeAssist ? 1 : 0.5, cursor: canRunStyleThemeAssist ? "pointer" : "not-allowed" }}
                        onClick={runStyleThemeAssist}
                        disabled={!canRunStyleThemeAssist}
                      >
                        {styleThemeAssistBusy ? "..." : "GPT 12"}
                      </button>
                    </div>
                    <div style={S.styleThemesGrid}>
                      {styleThemes.map((theme, index) => (
                        <input
                          key={`theme-${index + 1}`}
                          style={S.styleThemeInput}
                          value={theme}
                          onChange={(event) => updateStyleTheme(index, event.target.value)}
                          placeholder={t("workspace.themePlaceholder", { index: index + 1 })}
                        />
                      ))}
                    </div>
                  </div>
                </>
              ) : (
                <div style={S.templateList}>
                  {templates.map((item) => (
                    <div
                      key={item.id}
                      style={{
                        ...S.templateItem,
                        ...(item.id === activeTemplateId ? S.templateItemActive : null),
                        ...(!templatesEnabled ? S.templateItemDisabled : null),
                      }}
                      onClick={() => {
                        if (!templatesEnabled) return;
                        selectTemplateUsage(item.id);
                      }}
                    >
                      <span style={S.templateItemTitle}>{getLocalizedTemplateTitle(item.title, item.id, uiLanguage, false)}</span>
                      <span style={S.templateActions}>
                        <button
                          type="button"
                          style={S.templateEditBtn}
                          disabled={!templatesEnabled}
                          onClick={(event) => {
                            event.stopPropagation();
                            if (!templatesEnabled) return;
                            openTemplateEditor(item.id);
                          }}
                          title={t("template.edit")}
                        >
                          ✎
                        </button>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </aside>
          </div>
        </section>

        <div style={S.genRow}>
          <button style={{ ...S.genBtn, opacity: canGenerate ? 1 : 0.5 }}
            disabled={!canGenerate} onClick={handleGenerate}>
            {isProcessing
              ? <span style={{ display: "flex", alignItems: "center", gap: 8 }}><span style={S.btnSpin} /> {t("workspace.runningQueued", { running: runningCount, queued: queueCount })}</span>
              : taskMode === "compare"
              ? t("workspace.enqueueCompare")
              : taskMode === "style"
              ? t("workspace.enqueueStyle")
              : t("workspace.enqueueTask")}
          </button>
          {hasAnySuccess && <button style={S.zipBtn} onClick={() => downloadAllAsZip(turns)}>{t("workspace.downloadAll")}</button>}
        </div>
        <div style={S.folderRow}>
          <button
            style={S.zipBtn}
            onClick={() => handlePickHistoryFolder({ source: "manual" })}
            disabled={!folderSupported || isPickingHistoryFolder}
          >
            {historyDirHandle ? t("workspace.switchHistoryFolder") : t("workspace.selectHistoryFolder")}
          </button>
          {historyDirHandle && (
            <button style={S.zipBtn} onClick={() => loadHistoryFromFolder(historyDirHandle)}>
              {t("workspace.reloadHistory")}
            </button>
          )}
          <span style={S.folderHint}>
            {folderSupported
              ? historyDirName
                ? t("workspace.connected", { name: historyDirName })
                : t("workspace.noFolderSelected")
              : t("workspace.folderUnsupported")}
          </span>
        </div>
        <div style={S.atlasRow}>
          <span style={S.atlasCount}>{t("workspace.selectedCount", { count: selectedAtlasItems.length, max: MAX_ATLAS_SELECTED_IMAGES })}</span>
          <button
            type="button"
            style={{ ...S.zipBtn, padding: "8px 14px", fontSize: 12, opacity: selectedAtlasItems.length ? 1 : 0.5, cursor: selectedAtlasItems.length ? "pointer" : "not-allowed" }}
            onClick={clearAllSelections}
            disabled={!selectedAtlasItems.length || atlasBusy}
          >
            {t("workspace.clearSelections")}
          </button>
          <button
            type="button"
            style={{ ...S.zipBtn, padding: "8px 14px", fontSize: 12, opacity: historyDirHandle && selectedAtlasItems.length ? 1 : 0.5, cursor: historyDirHandle && selectedAtlasItems.length ? "pointer" : "not-allowed" }}
            onClick={exportAtlasSelection}
            disabled={!historyDirHandle || !selectedAtlasItems.length || atlasBusy}
          >
            {t("workspace.exportAtlas")}
          </button>
          {taskMode === "style" && (
            <button
              type="button"
              style={{ ...S.zipBtn, padding: "8px 14px", fontSize: 12, opacity: selectedAtlasItems.length ? 1 : 0.5, cursor: selectedAtlasItems.length ? "pointer" : "not-allowed" }}
              onClick={() => setShowAtlasThumbnailModal(true)}
              disabled={!selectedAtlasItems.length || atlasBusy}
            >
              {t("workspace.thumbnail")}
            </button>
          )}
          {atlasThumbnail && (
            <button
              type="button"
              style={S.atlasThumbBtn}
              onClick={() => setShowAtlasThumbnailModal(true)}
              title={t("atlas.openEditor")}
            >
              <img src={atlasThumbnail} alt={t("workspace.thumbnail")} style={S.atlasThumbImg} />
            </button>
          )}
        </div>
        {!!historyFolderMsg && <div style={S.folderMsg}>{historyFolderMsg}</div>}

        {activeTurn && (
          <section style={{ animation: "fadeIn 0.3s ease", marginBottom: 24 }}>
            <h3 style={{ fontSize: 12, fontFamily: mono, fontWeight: 600, letterSpacing: 1.2, textTransform: "uppercase", color: "#888", margin: "0 0 8px" }}>
              {t("workspace.currentDialog")}
            </h3>
            <TurnPanel
              turn={activeTurn}
              onPreview={openPreviewImage}
              onCancelModel={cancelModelTask}
              onDelete={deleteTurn}
              onReuse={reuseTurn}
              onHide={hideTurn}
              onSyncTemplate={syncTurnToTemplate}
              canSyncTemplate={templatesEnabled && (getTurnMode(activeTurn) === "style" ? !!activeStyleTemplateId : !!activeTemplateId)}
              onAddToCanvasImage={addImageToCanvas}
              selectedImageKeys={selectedImageKeys}
              onToggleImageSelect={toggleImageSelection}
              onRetryImage={retryImage}
              onAppendImage={appendResultImage}
              onSplitImage={openSplitModalForImage}
              retryingImageKeys={retryingImageKeys}
              splittingImageKeys={splittingImageKeys}
              compactStyleHistory={false}
              truncatePromptText={true}
              showModelSummary={true}
              enableInlineReferenceViewer={true}
            />
          </section>
        )}

        {historyTurns.length > 0 && (
          <section style={{ marginTop: 8 }}>
            <h3 style={{ fontSize: 12, fontFamily: mono, fontWeight: 600, letterSpacing: 1.2, textTransform: "uppercase", color: "#888", margin: "0 0 8px" }}>
              {t("workspace.historyDialogs")}
            </h3>
            <div style={{ borderRadius: 10, border: "1px solid rgba(255,255,255,0.06)", background: "rgba(0,0,0,0.4)", padding: 12 }}>
              {visibleHistory.map((turn) => (
                <div key={turn.id} style={{ padding: "8px 0", borderBottom: "1px solid rgba(255,255,255,0.04)" }}>
                  <TurnPanel
                    turn={turn}
                    onPreview={openPreviewImage}
                    onCancelModel={cancelModelTask}
                    onDelete={deleteTurn}
                    onReuse={reuseTurn}
                    onHide={hideTurn}
                    onSyncTemplate={syncTurnToTemplate}
                    canSyncTemplate={templatesEnabled && (getTurnMode(turn) === "style" ? !!activeStyleTemplateId : !!activeTemplateId)}
                    onAddToCanvasImage={addImageToCanvas}
                    selectedImageKeys={selectedImageKeys}
                    onToggleImageSelect={toggleImageSelection}
                    onRetryImage={retryImage}
                    onAppendImage={appendResultImage}
                    onSplitImage={openSplitModalForImage}
                    retryingImageKeys={retryingImageKeys}
                    splittingImageKeys={splittingImageKeys}
                    compactStyleHistory={false}
                    truncatePromptText={true}
                    showModelSummary={false}
                    enableInlineReferenceViewer={true}
                  />
                </div>
              ))}
              {hasMoreHistory && (
                <div style={{ display: "flex", justifyContent: "center", paddingTop: 8 }}>
                  <button style={S.zipBtn} onClick={() => setHistoryLimit((n) => n + 4)}>{t("workspace.loadMore")}</button>
                </div>
              )}
            </div>
          </section>
        )}
        </div>
      </main>

      <SettingsModal show={showSettings} onClose={() => setShowSettings(false)} proxyUrl={proxyUrl} setProxyUrl={setProxyUrl} uiLanguage={uiLanguage} setUiLanguage={setUiLanguage} groupPlatforms={groupPlatforms} setGroupPlatforms={setGroupPlatforms} />
      <ApiKeyModal
        show={showApiModal}
        onClose={() => setShowApiModal(false)}
        apiKeys={apiKeys}
        draftApiKeys={draftApiKeys}
        setDraftApiKeys={setDraftApiKeys}
        onSave={handleSaveApiKey}
        saveStateText={apiKeySaveStateText}
      />
      <GptAssistModal
        show={showGptAssistModal}
        onClose={() => setShowGptAssistModal(false)}
        prompt={gptAssistPrompt}
        draftPrompt={draftGptAssistPrompt}
        setDraftPrompt={setDraftGptAssistPrompt}
        sendPromptText={gptAssistSendPromptText}
        draftSendPromptText={draftGptAssistSendPromptText}
        setDraftSendPromptText={setDraftGptAssistSendPromptText}
        sendPromptImage={gptAssistSendPromptImage}
        draftSendPromptImage={draftGptAssistSendPromptImage}
        setDraftSendPromptImage={setDraftGptAssistSendPromptImage}
        styleThemePrompt={styleThemeAssistPrompt}
        draftStyleThemePrompt={draftStyleThemeAssistPrompt}
        setDraftStyleThemePrompt={setDraftStyleThemeAssistPrompt}
        onSave={handleSaveGptAssistPrompt}
        saveStateText={gptAssistSaveStateText}
        canSave={canSaveGptAssistPrompt}
        agentSkill={agentSkill}
        draftAgentSkill={draftAgentSkill}
        setDraftAgentSkill={setDraftAgentSkill}
        agentCount={agentPromptCount}
        draftAgentCount={draftAgentPromptCount}
        setDraftAgentCount={setDraftAgentPromptCount}
        agentSendImage={agentSendImage}
        draftAgentSendImage={draftAgentSendImage}
        setDraftAgentSendImage={setDraftAgentSendImage}
        agentResults={agentResults}
        setAgentResults={setAgentResults}
        agentBusy={agentBusy}
        agentMsg={agentMsg}
        onRunAgent={runAgentAssist}
        onFillCompare={fillCompareFromAgent}
        hasInputImage={!!uploadedImage}
      />
      <TemplateEditorModal
        show={showTemplateModal}
        onClose={() => setShowTemplateModal(false)}
        draft={templateDraft}
        setDraft={setTemplateDraft}
        onSave={saveTemplateDraft}
        canSave={!!templateDraft.title.trim() || !!templateDraft.body.trim() || !!templateDraft.backup.trim() || !!templateDraft.memo.trim()}
      />
      <StyleTemplateEditorModal
        show={showStyleTemplateModal}
        onClose={() => setShowStyleTemplateModal(false)}
        draft={styleTemplateDraft}
        setDraft={setStyleTemplateDraft}
        onSave={saveStyleTemplateDraft}
        canSave={!!styleTemplateDraft.title.trim() || !!styleTemplateDraft.body.trim()}
      />
      <DetectTemplateEditorModal
        show={showDetectTemplateModal}
        onClose={() => setShowDetectTemplateModal(false)}
        draft={detectTemplateDraft}
        setDraft={setDetectTemplateDraft}
        onSave={saveDetectTemplateDraft}
        canSave={!!detectTemplateDraft.title.trim() || !!detectTemplateDraft.body.trim()}
      />
      <InputImagesModal
        show={showInputImageModal}
        onClose={() => setShowInputImageModal(false)}
        title={t("images.inputTitle")}
        images={inputImageList}
        maxCount={MAX_INPUT_IMAGES_PER_BATCH}
        onUploadFiles={appendInputImageFiles}
        onRemoveAt={removeInputImageAt}
      />
      <PromptImageEditorModal
        show={showInputImageEditor}
        onClose={() => setShowInputImageEditor(false)}
        images={inputImageList}
        initialIndex={inputImageEditorIndex}
        onConfirm={confirmInputImageEditor}
      />
      <InputImagesModal
        show={showStyleReferenceModal}
        onClose={() => setShowStyleReferenceModal(false)}
        title={t("images.referenceTitle")}
        images={styleImageList}
        maxCount={MAX_STYLE_REFERENCE_IMAGES}
        onUploadFiles={appendStyleReferenceFiles}
        onRemoveAt={removeStyleReferenceAt}
      />
      <InputImagesModal
        show={showChatImageModal}
        onClose={() => setShowChatImageModal(false)}
        title={t("detect.images")}
        images={chatImages}
        maxCount={MAX_DETECT_IMAGES_PER_BATCH}
        onUploadFiles={appendChatImageFiles}
        onRemoveAt={removeChatImageAt}
      />
      <PromptImageEditorModal
        show={showChatImageEditor}
        onClose={() => setShowChatImageEditor(false)}
        images={chatImages}
        initialIndex={chatImageEditorIndex}
        onConfirm={confirmChatImageEditor}
      />
      <DetectTextCasesModal
        show={showChatTextModal}
        onClose={() => setShowChatTextModal(false)}
        initialRaw={chatTextCasesRaw}
        onConfirm={(cases, raw, compare) => {
          setChatTextCases(cases);
          setChatTextCasesRaw(raw);
          setChatCompareFields(Array.isArray(compare) ? compare : []);
          // 互斥：确认文本用例即清空图片。
          setChatImages([]);
          setShowChatTextModal(false);
        }}
      />
      <SelectionLimitModal
        show={showSelectionLimitModal}
        onClose={() => setShowSelectionLimitModal(false)}
        limit={MAX_ATLAS_SELECTED_IMAGES}
      />
      <AtlasThumbnailModal
        show={showAtlasThumbnailModal}
        onClose={() => setShowAtlasThumbnailModal(false)}
        items={selectedAtlasItems}
        onReorder={reorderAtlasSelection}
        onGenerate={generateAtlasThumbnail}
        thumbnail={atlasThumbnail}
        busy={atlasBusy}
        onPreview={openPreviewImage}
      />
      <SpriteSplitModal
        show={showSplitModal && activePage !== "split"}
        elevated={splitFromViewer}
        onClose={() => {
          setShowSplitModal(false);
          setSplitFromViewer(false);
          setSplitStatusText("");
          setSplitStatusTone("info");
        }}
        {...splitConsoleProps}
      />
      <ImagePreviewModal src={previewImage} onClose={() => setPreviewImage(null)} onSplit={openSplitFromViewer} />

      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600;700&family=DM+Sans:wght@400;500;600&family=Noto+Sans+SC:wght@300;400;500&display=swap');
        @keyframes spin { to { transform: rotate(360deg); } }
        @keyframes fadeIn { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }
        * { box-sizing: border-box; }
        ::-webkit-scrollbar { width: 6px; }
        ::-webkit-scrollbar-thumb { background: #333; border-radius: 3px; }
        [contenteditable="true"][data-placeholder]:empty::before {
          content: attr(data-placeholder);
          color: #6b7280;
          pointer-events: none;
        }
      `}</style>
    </div>
    </EvalScoreContext.Provider>
    </I18nContext.Provider>
  );
}
