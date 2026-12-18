/**
 * Verifica acesso sem alterar o plano ou os contadores recebidos.
 *
 * @param {{plan: string, action: string, usage?: Object}} input
 * @returns {{allowed: boolean, reason?: string, limit?: number}}
 */
export function checkAccess({ plan, action, usage } = {}) {
  if (plan === 'pro') {
    return { allowed: true };
  }

  if (plan !== 'free') {
    return {
      allowed: false,
      reason: 'invalid_plan'
    };
  }

  const limits = {
    new_diagnostic: {
      field: 'diagnosticsCompleted',
      limit: 1
    },
    practice_question: {
      field: 'weeklyQuestionsUsed',
      limit: 10
    }
  };

  if (action === 'full_report') {
    return {
      allowed: false,
      limit: 3,
      reason: 'upgrade_required'
    };
  }

  if (action === 'view_week_plan') {
    return usage?.requestedWeek === 1
      ? { allowed: true }
      : {
          allowed: false,
          limit: 1,
          reason: 'upgrade_required'
        };
  }

  const config = Object.hasOwn(limits, action)
    ? limits[action]
    : null;

  if (!config) {
    return {
      allowed: false,
      reason: 'invalid_action'
    };
  }

  const used = usage?.[config.field];

  if (!Number.isSafeInteger(used) || used < 0) {
    return {
      allowed: false,
      reason: 'invalid_usage'
    };
  }

  return used < config.limit
    ? { allowed: true }
    : {
        allowed: false,
        limit: config.limit,
        reason: 'limit_reached'
      };
}