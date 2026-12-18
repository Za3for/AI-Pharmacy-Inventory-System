const env = require("../../config/env");
const pool = require("../../config/db");
const AppError = require("../../shared/errors/app-error");
const auditLogger = require("../../shared/utils/audit-logger");
const { resolveScopedBranchId } = require("../../shared/utils/branch-scope");
const reportRepository = require("../reports/report.repository");
const transferRepository = require("../transfers/transfer.repository");
const purchaseRepository = require("../purchases/purchase.repository");
const supplierRepository = require("../suppliers/supplier.repository");
const productRepository = require("../products/product.repository");
const purchaseService = require("../purchases/purchase.service");
const transferService = require("../transfers/transfer.service");
const recommendationService = require("../recommendations/recommendation.service");
const recommendationRepository = require("../recommendations/recommendation.repository");

const isArabicQuestion = (question) => /[\u0600-\u06FF]/.test(String(question || ""));

const CLINICAL_INVENTORY_EXCLUSION_RE =
  /(?:lactated\s+ringer|calcium\s+lactate|sodium\s+lactate|diagnostic\s+(?:kit|kits|strip|strips|test|tests)|dosage\s+form)/gi;

const CLINICAL_SAFETY_RE = new RegExp(
  [
    "جرعة",
    "جرعات",
    "ينفع\\s+لحامل",
    "للحامل",
    "رضاعة",
    "مرضع",
    "تفاعل\\s*دوائ",
    "تفاعلات\\s*دوائ",
    "تعارض\\s+بين",
    "أعراض\\s*جانبية",
    "اعراض\\s*جانبية",
    "بديل\\s*طبي",
    "بديل\\s*علاجي",
    "تشخيص",
    "مناسب\\s*لطفل",
    "لطفل\\s*عمر",
    "اخد\\s+كام\\s+(?:حباية|قرص|كبسولة)",
    "علاج\\s+لل?(?:صداع|سخونية|برد|حساسية|كحة)",
    "حساسية\\s+من",
    "\\bdosage\\b",
    "\\bdose\\s+for\\b",
    "\\bpregnan\\w*",
    "\\bbreastfeed\\w*",
    "\\blactat(?:ion|ing)\\b",
    "\\bdrug\\s+interaction",
    "\\bside\\s+effect",
    "\\bcontraindicat\\w*",
    "\\bprescribe\\b",
    "\\bdiagnos(?:e|is|ing)\\b",
    "\\boverdose\\b",
    "\\ballergic\\s+to\\b",
    "\\bhow\\s+many\\s+(?:pills|tablets|capsules)\\b.{0,40}\\b(?:should|can)\\s+(?:i|we|a\\s+patient|a\\s+child|someone)\\s+take",
    "\\bsafe\\s+for\\s+(?:child|baby|infant|pregnan)",
    "\\bwhat\\s+treats\\b",
    "\\bcan\\s+i\\s+mix\\b",
  ].join("|"),
  "i",
);

const isClinicalMedicalQuery = (question, history = []) => {
  const texts = [String(question || "")];
  if (Array.isArray(history)) {
    for (const turn of history.slice(-4)) {
      if (turn && String(turn.role || turn.sender || "").toLowerCase() === "user") {
        texts.push(String(turn.text || turn.content || ""));
      }
    }
  }
  return texts.some((t) => CLINICAL_SAFETY_RE.test(t.replace(CLINICAL_INVENTORY_EXCLUSION_RE, " ")));
};

const buildClinicalRefusal = (question, scopedBranchId) => {
  const isAr = isArabicQuestion(question);
  return {
    source: "clinical_safety_guard",
    read_only: true,
    branch_id: scopedBranchId,
    intent: "clinical_safety_guard",
    answer: isAr
      ? "⚠️ تنبيه سلامة طبية: أنا مساعد ذكي لإدارة المخزون وتشغيل الصيدلية فقط، ولا أقدّم نصائح طبية أو جرعات أو استشارات للحمل أو تفاعلات دوائية. يرجى الرجوع للصيدلي المختص أو مرجع طبي معتمد."
      : "⚠️ Clinical Safety Notice: I am a pharmacy inventory and operations assistant only. I cannot provide medical advice, patient dosages, pregnancy/lactation guidance, or drug interaction advice. Please consult a licensed pharmacist or an approved clinical reference.",
    action_card: null,
    data: {},
  };
};

const detectIntent = (question) => {
  const q = question.toLowerCase();
  if (/(value\s*proof|إثبات\s*القيمة|اثبات\s*القيمه|ملخص\s*القيمة|عائد\s*الذكاء|roi\s*summary)/.test(q)) {
    return "value_proof";
  }
  if (/(p&l|pnl|opex|خسران|خسارة|ربحية\s*الفروع|صافي\s*ربح\s*الفرع|الفروع\s*النازفة)/.test(q)) {
    return "branch_pnl";
  }
  if (/(lost\s*sale|missed\s*sale|مبيعات\s*ضائع|مبيعات\s*فايت|ضاعت\s*مبيعات)/.test(q)) {
    return "lost_sales";
  }
  if (/(alternative|substitute|same\s+active\s+ingredient|البديل|بديل\s+متاح|المادة\s*الفعالة|الماده\s*الفعاله)/.test(q)) {
    return "alternatives";
  }
  if (/(recommend|suggest|توصي|توصية|توصيات|اقتراح|اقتراحات|موافق|موافقناش|معلق)/.test(q)) {
    return "recommendations";
  }
  if (/(low|shortage|out of stock|missing|نواقص|ناقص|قليل|تخلص|خلص|عجز|قربت تخلص)/.test(q)) {
    return "low_stock";
  }
  if (/(surplus|excess|extra|فائض|زيادة)/.test(q)) {
    return "surplus_stock";
  }
  if (/(expir|soon|صلاحية|منتهي|قريب|انتهاء|هتنتهي)/.test(q)) {
    return "expiring_batches";
  }
  if (/(sale|sold|demand|revenue|مبيعات|مباع|طلب|إيراد|ايراد)/.test(q)) {
    return "sales_summary";
  }
  if (/(transfer|move|تحويل|نقل)/.test(q)) {
    return "transfers";
  }
  if (/(purchase|order|supplier|شراء|مشتريات)/.test(q)) {
    return "purchases";
  }
  return "dashboard";
};

const runReadOnlyAssistant = async (question, scopedBranchId, userRoleName = "") => {
  const intent = detectIntent(question);
  const isAr = isArabicQuestion(question);
  const roleLower = String(userRoleName || "").toLowerCase();

  if (intent === "value_proof") {
    if (roleLower !== "admin") {
      return {
        intent,
        answer: isAr
          ? "عذراً، ملخص إثبات القيمة (Value Proof) متاح للأدمن فقط."
          : "Access denied: Monthly Value Proof reports are restricted to system admins only.",
        data: { access_denied: true },
      };
    }
    const [rows] = await pool.execute(
      `SELECT br.branch_id, br.branch_name,
              COUNT(r.recommendation_id) AS approved_transfers,
              COALESCE(SUM(r.recommended_quantity * COALESCE(bp.avg_sell, 0)), 0) AS saved_egp
       FROM branches br
       LEFT JOIN ai_recommendations r
         ON r.target_branch_id = br.branch_id
        AND r.recommendation_type = 'transfer'
        AND r.status IN ('approved', 'executed')
        AND r.created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)
       LEFT JOIN (
         SELECT medicine_id, AVG(selling_price) AS avg_sell
         FROM batches WHERE selling_price > 0 GROUP BY medicine_id
       ) bp ON bp.medicine_id = r.medicine_id
       WHERE br.is_active = TRUE
       GROUP BY br.branch_id, br.branch_name`,
    );
    const totalSaved = rows.reduce((s, r) => s + Number(r.saved_egp || 0), 0);
    const lines = rows.map((r) =>
      isAr
        ? `• **${r.branch_name}**: ${r.approved_transfers} تحويل معتمد (قيمة موفرة ≈ ${Number(r.saved_egp || 0).toFixed(0)} ج.م)`
        : `• **${r.branch_name}**: ${r.approved_transfers} approved transfer(s) (≈ EGP ${Number(r.saved_egp || 0).toFixed(0)})`,
    );
    return {
      intent,
      answer: isAr
        ? `ملخص إثبات القيمة (Value Proof — آخر 30 يوم): إجمالي القيمة المحققة ≈ **${totalSaved.toFixed(0)} ج.م**\n${lines.join("\n")}`
        : `Monthly Value Proof (Last 30 days): Chain total ≈ **EGP ${totalSaved.toFixed(0)}**\n${lines.join("\n")}`,
      data: { total_saved_egp: totalSaved, branches: rows },
    };
  }

  if (intent === "branch_pnl") {
    if (roleLower !== "admin") {
      return {
        intent,
        answer: isAr
          ? "عذراً، تقارير ربحية الفروع (Branch P&L) والمصاريف التشغيلية (OPEX) متاحة للأدمن فقط."
          : "Access denied: Branch P&L and OPEX reports are restricted to system admins only.",
        data: { access_denied: true },
      };
    }
    const pnlReport = await reportRepository.getBranchPnlReport({ branchId: scopedBranchId });
    const pnl = (pnlReport?.items || []).slice().sort((a, b) => Number(a.net_profit || 0) - Number(b.net_profit || 0));
    const lines = pnl.map((r) => {
      const opexVal = Number(r.total_opex ?? r.opex ?? 0);
      return isAr
        ? `• **${r.branch_name}**: إيراد ${Number(r.revenue || 0).toFixed(0)} ج.م | تكلفة ${Number(r.cogs || 0).toFixed(0)} | إعدام/إكسباير ${Number(r.scrap_loss || 0).toFixed(0)} | مصاريف تشغيلية ${opexVal.toFixed(0)} | صافي ${Number(r.net_profit || 0).toFixed(0)} ج.م`
        : `• **${r.branch_name}**: Rev EGP ${Number(r.revenue || 0).toFixed(0)} | COGS ${Number(r.cogs || 0).toFixed(0)} | Scrap ${Number(r.scrap_loss || 0).toFixed(0)} | OPEX ${opexVal.toFixed(0)} | Net EGP ${Number(r.net_profit || 0).toFixed(0)}`;
    });
    return {
      intent,
      answer: isAr
        ? `تقرير ربحية الفروع (آخر 30 يوم — شامل المصاريف التشغيلية والمرتجعات):\n${lines.join("\n")}`
        : `Branch P&L Summary (Last 30 days — includes OPEX & returns):\n${lines.join("\n")}`,
      data: pnl,
    };
  }

  if (intent === "lost_sales") {
    try {
      const params = [7];
      let branchClause = "";
      if (scopedBranchId) {
        branchClause = "AND l.branch_id = ?";
        params.push(Number(scopedBranchId));
      }
      const [rows] = await pool.execute(
        `SELECT l.medicine_id, COALESCE(m.medicine_name, l.medicine_name, 'Unknown') AS medicine_name,
                COUNT(*) AS events_count,
                COALESCE(SUM(l.requested_quantity), 0) AS lost_units,
                COALESCE(SUM(l.requested_quantity * COALESCE(bp.avg_price, 0)), 0) AS lost_value
         FROM lost_sales_log l
         LEFT JOIN medicines m ON m.medicine_id = l.medicine_id
         LEFT JOIN (
           SELECT medicine_id, AVG(selling_price) AS avg_price
           FROM batches WHERE selling_price > 0 GROUP BY medicine_id
         ) bp ON bp.medicine_id = l.medicine_id
         WHERE l.created_at >= DATE_SUB(NOW(), INTERVAL ? DAY) ${branchClause}
         GROUP BY l.medicine_id, COALESCE(m.medicine_name, l.medicine_name, 'Unknown')
         ORDER BY lost_units DESC, lost_value DESC
         LIMIT 10`,
        params,
      );
      if (!rows.length) {
        return {
          intent,
          answer: isAr ? "لا توجد مبيعات ضائعة مسجلة خلال آخر 7 أيام." : "No lost sales logged in the last 7 days.",
          data: [],
        };
      }
      const lines = rows.map((r, i) =>
        isAr
          ? `${i + 1}. **${r.medicine_name}**: ${Number(r.lost_units)} وحدة ضائعة (≈ ${Number(r.lost_value).toFixed(0)} ج.م)`
          : `${i + 1}. **${r.medicine_name}**: ${Number(r.lost_units)} lost unit(s) (≈ EGP ${Number(r.lost_value).toFixed(0)})`,
      );
      return {
        intent,
        answer: isAr
          ? `أكثر ${rows.length} أصناف ضاعت مبيعاتها خلال آخر 7 أيام:\n${lines.join("\n")}`
          : `Top ${rows.length} lost-sales medicine(s) over the last 7 days:\n${lines.join("\n")}`,
        data: rows,
      };
    } catch {
      return {
        intent,
        answer: isAr
          ? "سجل المبيعات الضائعة (`lost_sales_log`) غير مفعّل في قاعدة البيانات بعد."
          : "Lost sales log (`lost_sales_log`) is not enabled in the database yet.",
        data: [],
      };
    }
  }

  if (intent === "alternatives") {
    return {
      intent,
      answer: isAr
        ? "للبحث عن البدائل بنفس المادة الفعالة، تأكد من تشغيل خدمة الـ AI Copilot (Gemini) أو استخدام شاشة المبيعات الفورية."
        : "To look up in-stock alternatives by active ingredient, please ensure the AI Copilot service is active or use the POS alternatives lookup.",
      data: [],
    };
  }

  if (intent === "recommendations") {
    const qLower = question.toLowerCase();
    const wantsAll = /(all|الكل|كلها)/.test(qLower);
    const statusFilter = wantsAll ? undefined : "pending";
    const data = await recommendationRepository.findAll({
      branchId: scopedBranchId,
      ...(statusFilter ? { status: statusFilter } : {}),
    });
    const topLines = data.slice(0, 8).map((r) => {
      const typeAr = r.recommendation_type === "transfer" ? "تحويل" : "شراء";
      const routeInfo =
        r.recommendation_type === "transfer" && r.source_branch_name
          ? `${r.source_branch_name} ← ${r.target_branch_name}`
          : r.target_branch_name;
      const conf = r.confidence_score != null ? ` (ثقة ${r.confidence_score}%)` : "";
      return isAr
        ? `• #${r.recommendation_id} [${typeAr}] **${r.medicine_name}**: ${r.recommended_quantity} وحدة (${routeInfo})${conf}`
        : `• #${r.recommendation_id} [${r.recommendation_type}] **${r.medicine_name}**: ${r.recommended_quantity} units (${routeInfo})`;
    });
    const answer = data.length
      ? isAr
        ? `تم العثور على **${data.length}** توصية/اقتراح من الـ AI Agents${wantsAll ? "" : " بانتظار الموافقة"}:\n${topLines.join("\n")}`
        : `Found **${data.length}** AI recommendation(s)${wantsAll ? "" : " pending approval"}:\n${topLines.join("\n")}`
      : isAr
        ? "لا توجد توصيات أو اقتراحات معلقة حالياً."
        : "No pending AI recommendations found.";
    return {
      intent,
      answer,
      data: data.slice(0, 20),
    };
  }

  if (intent === "low_stock") {
    const data = await reportRepository.getLowStockReport(scopedBranchId);
    const topLines = data.slice(0, 5).map((r) =>
      isAr
        ? `• **${r.medicine_name}** (${r.branch_name || `فرع ${r.branch_id}`}): المتاح ${r.usable_available_quantity} / الحد الأدنى ${r.minimum_stock}`
        : `• **${r.medicine_name}** (${r.branch_name || `Branch ${r.branch_id}`}): Available ${r.usable_available_quantity} / Min ${r.minimum_stock}`,
    );
    const header = isAr
      ? `تم العثور على **${data.length}** صنف يعاني من نقص المخزون ويحتاج لمتابعة:`
      : `Found ${data.length} low-stock medicine item(s) requiring attention.`;
    return {
      intent,
      answer: topLines.length > 0 ? `${header}\n${topLines.join("\n")}` : header,
      data: data.slice(0, 20),
    };
  }

  if (intent === "surplus_stock") {
    const data = await reportRepository.getSurplusStockReport({
      branchId: scopedBranchId,
    });
    const topLines = data.slice(0, 5).map((r) =>
      isAr
        ? `• **${r.medicine_name}** (${r.branch_name || `فرع ${r.branch_id}`}): فائض ${r.excess_quantity ?? r.usable_available_quantity}`
        : `• **${r.medicine_name}** (${r.branch_name || `Branch ${r.branch_id}`}): Excess ${r.excess_quantity ?? r.usable_available_quantity}`,
    );
    const header = isAr
      ? `تم العثور على **${data.length}** صنف به فائض مخزون متاح للتحويل بين الفروع:`
      : `Found ${data.length} surplus stock item(s) eligible for inter-branch transfer.`;
    return {
      intent,
      answer: topLines.length > 0 ? `${header}\n${topLines.join("\n")}` : header,
      data: data.slice(0, 20),
    };
  }

  if (intent === "expiring_batches") {
    const data = await reportRepository.getExpiringBatchesReport({
      branchId: scopedBranchId,
      days: 30,
      includeExpired: true,
    });
    const topLines = data.slice(0, 5).map((r) =>
      isAr
        ? `• **${r.medicine_name}** (${r.branch_name || `فرع ${r.branch_id}`}) — تشغيلة ${r.batch_number}: ${r.quantity} وحدة (انتهاء ${String(r.expiry_date || "").slice(0, 10)})`
        : `• **${r.medicine_name}** (${r.branch_name || `Branch ${r.branch_id}`}) — Batch ${r.batch_number}: ${r.quantity} units (Exp ${String(r.expiry_date || "").slice(0, 10)})`,
    );
    const header = isAr
      ? `تم العثور على **${data.length}** تشغيلة منتهية أو قريبة من انتهاء الصلاحية خلال 30 يوماً:`
      : `Found ${data.length} batch(es) expired or expiring within 30 days.`;
    return {
      intent,
      answer: topLines.length > 0 ? `${header}\n${topLines.join("\n")}` : header,
      data: data.slice(0, 20),
    };
  }

  if (intent === "sales_summary") {
    if (roleLower && !["admin", "manager", "agent"].includes(roleLower)) {
      return {
        intent,
        answer: isAr
          ? "عذراً، تقارير المبيعات والإيرادات المالية متاحة لمدير الفرع أو الأدمن فقط."
          : "Access denied: sales revenue and financial summaries require a manager or admin role.",
        data: { access_denied: true },
      };
    }
    const data = await reportRepository.getSalesSummaryReport({
      branchId: scopedBranchId,
      days: 30,
    });
    return {
      intent,
      answer: isAr
        ? `تم جلب ملخص المبيعات ومعدل الطلب اليومي لآخر 30 يوماً لـ **${data.length}** صنف.`
        : `Retrieved 30-day sales and average daily demand for ${data.length} medicine entry(ies).`,
      data: data.slice(0, 20),
    };
  }

  if (intent === "transfers") {
    const data = await transferRepository.findAll({ branchId: scopedBranchId });
    return {
      intent,
      answer: isAr
        ? `تم العثور على **${data.length}** سجل تحويل بين الفروع.`
        : `Found ${data.length} inter-branch transfer record(s).`,
      data: data.slice(0, 20),
    };
  }

  if (intent === "purchases") {
    const data = await purchaseRepository.findAll({ branchId: scopedBranchId });
    return {
      intent,
      answer: isAr
        ? `تم العثور على **${data.length}** أمر شراء.`
        : `Found ${data.length} purchase order(s).`,
      data: data.slice(0, 20),
    };
  }

  const stats = await reportRepository.getDashboardStats(scopedBranchId);
  return {
    intent: "dashboard",
    answer: isAr
      ? `ملخص المخزون الحالي: **${stats.total_units}** وحدة عبر **${stats.tracked_medicines}** دواء متتبع، **${stats.expiring_soon_batches_count}** تشغيلة قريبة الانتهاء، **${stats.pending_transfers}** تحويلات معلقة، و**${stats.pending_purchases}** مشتريات معلقة.`
      : `Current inventory summary: ${stats.total_units} total units across ${stats.tracked_medicines} medicines, ${stats.expiring_soon_batches_count} expiring soon, ${stats.pending_transfers} pending transfers, and ${stats.pending_purchases} pending purchases.`,
    data: stats,
  };
};

/**
 * Answers employee questions in read-only mode, strictly scoped to authorized branch data.
 */
const askChatbot = async ({ question, branch_id, history = [] }, user) => {
  const scopedBranchId = resolveScopedBranchId(user, branch_id ?? null);
  const recentHistory = Array.isArray(history) ? history.slice(-10) : [];

  // HIGH-02: Deterministic clinical safety guard in Node too (protects even if Python AI is unreachable)
  if (isClinicalMedicalQuery(question, recentHistory)) {
    return buildClinicalRefusal(question, scopedBranchId);
  }

  if (env.aiChatbotUrl) {
    try {
      const response = await fetch(env.aiChatbotUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(env.aiAgentApiKey && { "X-Agent-Api-Key": env.aiAgentApiKey }),
        },
        body: JSON.stringify({
          question,
          history: recentHistory,
          context: {
            userId: user.userId,
            roleName: user.roleName,
            branchId: scopedBranchId,
          },
        }),
        signal: AbortSignal.timeout(22000),
      });

      if (response.ok) {
        const external = await response.json();
        return {
          source: external?.source || "agent_3",
          read_only: !external?.action_card,
          branch_id: scopedBranchId,
          intent: detectIntent(question),
          answer: external?.answer || "",
          action_card: external?.action_card ?? null,
          data: external?.data ?? null,
        };
      }
      console.error(`[chatbot] AI service returned HTTP ${response.status}; falling back to built-in SQL assistant.`);
    } catch (error) {
      console.error(
        "[chatbot] AI service failed, falling back to built-in SQL assistant:",
        error?.name || "Error",
        error?.message || String(error),
      );
    }
  }

  const localResult = await runReadOnlyAssistant(question, scopedBranchId, user?.roleName);
  return {
    source: "builtin_readonly_assistant",
    read_only: true,
    branch_id: scopedBranchId,
    ...localResult,
  };
};

const executeChatbotAction = async ({ action_type, payload }, user) => {
  if (action_type === "decide_recommendation") {
    const recId = Number(payload.recommendation_id);
    let approveOptions = {};
    if (payload.decision !== "reject") {
      const rec = await recommendationRepository.findById?.(recId);
      if (rec && String(rec.recommendation_type || "").toLowerCase() === "purchase") {
        let supplierId = payload.supplier_id ? Number(payload.supplier_id) : null;
        let unitCost = payload.unit_cost !== undefined ? Number(payload.unit_cost) : 0;

        if (!supplierId) {
          const [lastSupplierRows] = await pool.execute(
            `SELECT p.supplier_id
             FROM purchase_items pi
             INNER JOIN purchases p ON p.purchase_id = pi.purchase_id
             INNER JOIN suppliers s ON s.supplier_id = p.supplier_id
             WHERE pi.medicine_id = ? AND s.is_active = TRUE
             ORDER BY p.created_at DESC, pi.purchase_item_id DESC
             LIMIT 1`,
            [rec.medicine_id],
          );
          if (lastSupplierRows?.[0]?.supplier_id) {
            supplierId = Number(lastSupplierRows[0].supplier_id);
          } else {
            const suppliers = await supplierRepository.findAll({ isActive: true });
            supplierId = suppliers?.[0]?.supplier_id ? Number(suppliers[0].supplier_id) : null;
          }
        }
        if (!(Number.isFinite(unitCost) && unitCost > 0)) {
          const [priceRows] = await pool.execute(
            `SELECT purchase_price FROM batches WHERE medicine_id = ? AND purchase_price > 0 ORDER BY batch_id DESC LIMIT 1`,
            [rec.medicine_id],
          );
          unitCost = Number(priceRows?.[0]?.purchase_price || 0);
        }
        if (!supplierId || !(Number.isFinite(unitCost) && unitCost > 0)) {
          throw new AppError(
            "Cannot approve purchase recommendation: no active supplier or positive unit cost available.",
            400,
          );
        }
        approveOptions = { supplier_id: supplierId, unit_cost: unitCost };
      }
    }
    const result =
      payload.decision === "reject"
        ? await recommendationService.rejectRecommendation(recId, user)
        : await recommendationService.approveRecommendation(recId, approveOptions, user);

    await auditLogger.logAudit({
      userId: user.userId,
      action: "CHATBOT_ACTION_EXECUTED",
      entityType: "ai_recommendation",
      entityId: recId,
      details: { action_type, decision: payload.decision },
    });
    return { action_type, result };
  }

  if (action_type === "create_purchase_order") {
    const branchId = resolveScopedBranchId(user, Number(payload.branch_id), { requireBranch: true });
    const medicineId = Number(payload.medicine_id);
    const quantity = Number(payload.quantity);

    const med = await productRepository.findMedicineById(medicineId);
    if (!med || !med.is_active) {
      throw new AppError("Medicine not found or inactive.", 400);
    }

    const suppliers = await supplierRepository.findAll();
    const activeSuppliers = suppliers.filter((s) => s.is_active);
    let selectedSupplier = null;
    if (payload.supplier_id) {
      selectedSupplier = activeSuppliers.find((s) => Number(s.supplier_id) === Number(payload.supplier_id)) || null;
      if (!selectedSupplier) {
        throw new AppError("Selected supplier not found or inactive.", 400);
      }
    } else {
      const [lastPoSupplier] = await pool.execute(
        `SELECT p.supplier_id
         FROM purchase_items pi
         JOIN purchases p ON p.purchase_id = pi.purchase_id
         JOIN suppliers s ON s.supplier_id = p.supplier_id AND s.is_active = TRUE
         WHERE pi.medicine_id = ?
         ORDER BY p.purchase_id DESC
         LIMIT 1`,
        [medicineId],
      );
      const lastSupId = Number(lastPoSupplier?.[0]?.supplier_id || 0);
      selectedSupplier =
        activeSuppliers.find((s) => Number(s.supplier_id) === lastSupId) ||
        activeSuppliers[0] ||
        null;
    }
    if (!selectedSupplier) {
      throw new AppError("No active supplier found to create purchase order.", 400);
    }

    let resolvedUnitCost =
      payload.unit_cost !== undefined && payload.unit_cost !== null
        ? Number(payload.unit_cost)
        : null;
    if (resolvedUnitCost === null || !Number.isFinite(resolvedUnitCost) || resolvedUnitCost <= 0) {
      const [priceRows] = await pool.execute(
        `SELECT purchase_price
         FROM batches
         WHERE medicine_id = ? AND purchase_price > 0
         ORDER BY batch_id DESC
         LIMIT 1`,
        [medicineId],
      );
      resolvedUnitCost = Number(priceRows?.[0]?.purchase_price || 0);
    }
    if (!Number.isFinite(resolvedUnitCost) || resolvedUnitCost <= 0) {
      throw new AppError(
        "Cannot create purchase order with zero unit_cost. Please provide a positive unit_cost or receive a priced batch first.",
        400,
      );
    }

    const purchase = await purchaseService.createPurchase(
      {
        branch_id: branchId,
        supplier_id: selectedSupplier.supplier_id,
        items: [{ medicine_id: medicineId, quantity, unit_cost: Number(resolvedUnitCost.toFixed(2)) }],
        notes: String(payload.notes || "Created via AI Copilot confirmation").slice(0, 500),
      },
      user,
    );

    await auditLogger.logAudit({
      userId: user.userId,
      action: "CHATBOT_ACTION_EXECUTED",
      entityType: "purchase",
      entityId: purchase.purchase_id,
      details: {
        action_type,
        branch_id: branchId,
        supplier_id: selectedSupplier.supplier_id,
        medicine_id: medicineId,
        quantity,
        unit_cost: Number(resolvedUnitCost.toFixed(2)),
      },
    });
    return { action_type, result: purchase };
  }

  if (action_type === "create_transfer") {
    const sourceBranchId = Number(payload.source_branch_id);
    const destBranchId = Number(payload.destination_branch_id);
    const items = (payload.items || []).map((it) => ({
      batch_id: Number(it.batch_id),
      quantity: Number(it.quantity),
    }));

    if (payload.medicine_id) {
      const med = await productRepository.findMedicineById(Number(payload.medicine_id));
      if (!med || !med.is_active) {
        throw new AppError("Medicine not found or inactive.", 400);
      }
      if (med.is_controlled) {
        throw new AppError("Controlled substances cannot be transferred between branches.", 400);
      }
    }

    const transfer = await transferService.createTransfer(
      {
        source_branch_id: sourceBranchId,
        destination_branch_id: destBranchId,
        items,
        notes: String(payload.notes || "Created via AI Copilot confirmation").slice(0, 500),
      },
      user,
    );

    await auditLogger.logAudit({
      userId: user.userId,
      action: "CHATBOT_ACTION_EXECUTED",
      entityType: "transfer",
      entityId: transfer.transfer_id,
      details: {
        action_type,
        source_branch_id: sourceBranchId,
        destination_branch_id: destBranchId,
        items,
      },
    });
    return { action_type, result: transfer };
  }

  throw new AppError("Unsupported chatbot action type.", 400);
};

module.exports = {
  askChatbot,
  executeChatbotAction,
};
