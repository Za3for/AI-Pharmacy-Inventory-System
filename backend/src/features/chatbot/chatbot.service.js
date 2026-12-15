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
const recommendationService = require("../recommendations/recommendation.service");

const isArabicQuestion = (question) => /[\u0600-\u06FF]/.test(String(question || ""));

const detectIntent = (question) => {
  const q = question.toLowerCase();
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

const runReadOnlyAssistant = async (question, scopedBranchId) => {
  const intent = detectIntent(question);
  const isAr = isArabicQuestion(question);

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
    } catch (error) {
      console.error(
        "[chatbot] AI service failed, falling back to built-in SQL assistant:",
        error?.name || "Error",
        error?.message || String(error),
      );
    }
  }

  const localResult = await runReadOnlyAssistant(question, scopedBranchId);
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
    const result =
      payload.decision === "reject"
        ? await recommendationService.rejectRecommendation(recId, user)
        : await recommendationService.approveRecommendation(recId, {}, user);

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

  throw new AppError("Unsupported chatbot action type.", 400);
};

module.exports = {
  askChatbot,
  executeChatbotAction,
};
