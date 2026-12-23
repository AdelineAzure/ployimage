import React from "react";
import { S, mono } from "../../styles/appStyles";
import { useI18n } from "../../i18n";
export function DetectionControls({DETECT_MODELS,selectedDetectModels,setSelectedDetectModels,normalizeSelectedDetectModels,chatImages,getDetectModel,detectOverview,detectTemplates,detectTemplateStats,activeDetectTemplateId,selectDetectTemplate,openDetectTemplateEditor, hasAccess, hint, footer, children, readOnly=false}) {
 const {t}=useI18n();
 return (
          <section style={{ marginBottom: 24 }}>
            <div className="detect-layout" style={S.modelTemplateGrid}>
              <div style={S.modelsPanel}>
                <div style={S.modelsHeadRow}>
                  <label style={{ ...S.label, marginBottom: 0 }}>
                    {t("workspace.models")}{" "}
                    <span style={{ color: "#888", fontWeight: 400 }}>
                      ({selectedDetectModels.length}/{DETECT_MODELS.length})
                    </span>
                  </label>
                  <span style={{ fontFamily: mono, fontSize: 11, color: "#71717a" }}>
                    {hint || t("detect.modelsHint")}
                  </span>
                </div>
                {/* 检测模型多选：勾两个就把同一批用例各跑一遍，结果并排成两张卡做对比。
                    没配 Key 的模型照常可勾（点了会在小组上报缺 Key），但 chip 上灰一点做提示。 */}
                <div style={{ display: "grid", gridTemplateColumns: `repeat(${DETECT_MODELS.length}, minmax(0, 1fr))`, gap: 8, marginTop: 4 }}>
                  {DETECT_MODELS.map((model) => {
                    const selected = selectedDetectModels.includes(model.id);
                    const hasKey = hasAccess(model);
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
                        disabled={readOnly || isLastSelected}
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
                <div className="detect-stats" style={{ display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", gap: 8, marginTop: 4 }}>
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
                {children}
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
                        onClick={() => !readOnly && selectDetectTemplate(tpl.id)}
                        title={tpl.body ? tpl.body.slice(0, 120) : t("detect.emptyTemplate")}
                        style={{ ...S.templateItem, ...(active ? S.templateItemActive : null) }}
                      >
                        <span style={S.templateItemTitle}>{tpl.title}</span>
                        <span style={S.templateActions}>
                          <span style={{ fontFamily: mono, fontSize: 10, color: rate === null ? "#52525b" : rate > 0 ? "#fca5a5" : "#86efac", flexShrink: 0 }}>
                            {rate === null ? "—" : `${rate}%`}
                          </span>
                          {openDetectTemplateEditor && <button
                            type="button"
                            style={S.templateEditBtn}
                            onClick={(event) => {
                              event.stopPropagation();
                              openDetectTemplateEditor(tpl.id);
                            }}
                            title={t("template.edit")}
                          >
                            ✎
                          </button>}
                        </span>
                      </div>
                    );
                  })}
                </div>
                <p style={{ fontFamily: mono, fontSize: 11, color: "#71717a", marginTop: 10, lineHeight: 1.5 }}>
                  {footer || t("detect.templateHint")}
                </p>
              </aside>
            </div>
          </section>

 );
}
