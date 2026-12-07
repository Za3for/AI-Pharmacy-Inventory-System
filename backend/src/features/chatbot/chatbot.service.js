const env = require("../../config/env");
const { resolveScopedBranchId } = require("../../shared/utils/branch-scope");
const reportRepository = require("../reports/report.repository");
const transferRepository = require("../transfers/transfer.repository");
const purchaseRepository = require("../purchases/purchase.repository");

const detectIntent = (question) => {
  const q = question.toLowerCase();
  if (/(low|shortage|out of stock|missing|نواقص|ناقص|قليل)/.test(q)) {
    return "low_stock";
  }
  if (/(surplus|excess|extra|فائض|زيادة)/.test(q)) {
    return "surplus_stock";
  }
  if (/(expir|soon|صلاحية|منتهي|قريب)/.test(q)) {
    return "expiring_batches";
  }
  if (/(sale|sold|demand|revenue|مبيعات|مباع|طلب)/.test(q)) {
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

  if (intent === "low_stock") {
    const data = await reportRepository.getLowStockReport(scopedBranchId);
    return {
      intent,
      answer: `Found ${data.length} low-stock medicine item(s) requiring attention.`,
      data: data.slice(0, 20),
    };
  }

  if (intent === "surplus_stock") {
    const data = await reportRepository.getSurplusStockReport({
      branchId: scopedBranchId,
    });
    return {
      intent,
      answer: `Found ${data.length} surplus stock item(s) eligible for inter-branch transfer.`,
      data: data.slice(0, 20),
    };
  }

  if (intent === "expiring_batches") {
    const data = await reportRepository.getExpiringBatchesReport({
      branchId: scopedBranchId,
      days: 30,
      includeExpired: true,
    });
    return {
      intent,
      answer: `Found ${data.length} batch(es) expired or expiring within 30 days.`,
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
      answer: `Retrieved 30-day sales and average daily demand for ${data.length} medicine entry(ies).`,
      data: data.slice(0, 20),
    };
  }

  if (intent === "transfers") {
    const data = await transferRepository.findAll({ branchId: scopedBranchId });
    return {
      intent,
      answer: `Found ${data.length} inter-branch transfer record(s).`,
      data: data.slice(0, 20),
    };
  }

  if (intent === "purchases") {
    const data = await purchaseRepository.findAll({ branchId: scopedBranchId });
    return {
      intent,
      answer: `Found ${data.length} purchase order(s).`,
      data: data.slice(0, 20),
    };
  }

  const stats = await reportRepository.getDashboardStats(scopedBranchId);
  return {
    intent: "dashboard",
    answer: `Current inventory summary: ${stats.total_units} total units across ${stats.tracked_medicines} medicines, ${stats.expiring_soon_batches_count} expiring soon, ${stats.pending_transfers} pending transfers, and ${stats.pending_purchases} pending purchases.`,
    data: stats,
  };
};

/**
 * Answers employee questions in read-only mode, strictly scoped to authorized branch data.
 */
const askChatbot = async ({ question, branch_id }, user) => {
  const scopedBranchId = resolveScopedBranchId(user, branch_id ?? null);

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
          context: {
            userId: user.userId,
            roleName: user.roleName,
            branchId: scopedBranchId,
          },
        }),
        signal: AbortSignal.timeout(15000),
      });

      if (response.ok) {
        const external = await response.json();
        return {
          source: "agent_3",
          read_only: true,
          branch_id: scopedBranchId,
          intent: detectIntent(question),
          answer: external?.answer || "",
          data: external?.data ?? null,
        };
      }
    } catch (error) {
      // Fallback safely to built-in read-only SQL assistant if external Agent 3 service is offline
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

module.exports = {
  askChatbot,
};
