import { describe, expect, it } from 'vitest';
import { checkAccess } from './planGate.js';

describe('checkAccess', () => {
  describe('plano free', () => {
    it('permite o primeiro diagnóstico', () => {
      const result = checkAccess({
        plan: 'free',
        action: 'new_diagnostic',
        usage: {
          diagnosticsCompleted: 0
        }
      });

      expect(result).toEqual({
        allowed: true
      });
    });

    it.each([1, 2])(
      'bloqueia diagnóstico com %i realizados',
      (diagnosticsCompleted) => {
        const result = checkAccess({
          plan: 'free',
          action: 'new_diagnostic',
          usage: {
            diagnosticsCompleted
          }
        });

        expect(result).toEqual({
          allowed: false,
          limit: 1,
          reason: 'limit_reached'
        });
      }
    );

    it.each([0, 9])(
      'permite questões com %i utilizadas na semana',
      (weeklyQuestionsUsed) => {
        const result = checkAccess({
          plan: 'free',
          action: 'practice_question',
          usage: {
            weeklyQuestionsUsed
          }
        });

        expect(result).toEqual({
          allowed: true
        });
      }
    );

    it.each([10, 11])(
      'bloqueia questões com %i utilizadas na semana',
      (weeklyQuestionsUsed) => {
        const result = checkAccess({
          plan: 'free',
          action: 'practice_question',
          usage: {
            weeklyQuestionsUsed
          }
        });

        expect(result).toEqual({
          allowed: false,
          limit: 10,
          reason: 'limit_reached'
        });
      }
    );

    it('permite visualizar a semana 1', () => {
      const result = checkAccess({
        plan: 'free',
        action: 'view_week_plan',
        usage: {
          requestedWeek: 1
        }
      });

      expect(result).toEqual({
        allowed: true
      });
    });

    it.each([0, 2, 3])(
      'bloqueia visualizar a semana %i',
      (requestedWeek) => {
        const result = checkAccess({
          plan: 'free',
          action: 'view_week_plan',
          usage: {
            requestedWeek
          }
        });

        expect(result).toEqual({
          allowed: false,
          limit: 1,
          reason: 'upgrade_required'
        });
      }
    );

    it('bloqueia relatório completo', () => {
      const result = checkAccess({
        plan: 'free',
        action: 'full_report',
        usage: {}
      });

      expect(result).toEqual({
        allowed: false,
        limit: 3,
        reason: 'upgrade_required'
      });
    });

    it('bloqueia uso ausente', () => {
      const result = checkAccess({
        plan: 'free',
        action: 'practice_question'
      });

      expect(result).toEqual({
        allowed: false,
        reason: 'invalid_usage'
      });
    });

    it('bloqueia contadores negativos', () => {
      const result = checkAccess({
        plan: 'free',
        action: 'new_diagnostic',
        usage: {
          diagnosticsCompleted: -1
        }
      });

      expect(result).toEqual({
        allowed: false,
        reason: 'invalid_usage'
      });
    });
  });

  describe('plano pro', () => {
    it.each([
      'new_diagnostic',
      'practice_question',
      'view_week_plan',
      'full_report'
    ])(
      'libera a ação %s independentemente do uso',
      (action) => {
        const result = checkAccess({
          plan: 'pro',
          action,
          usage: {
            diagnosticsCompleted: 999,
            weeklyQuestionsUsed: 999,
            requestedWeek: 50
          }
        });

        expect(result).toEqual({
          allowed: true
        });
      }
    );
  });

  describe('validações', () => {
    it('bloqueia planos desconhecidos', () => {
      const result = checkAccess({
        plan: 'unknown',
        action: 'new_diagnostic'
      });

      expect(result).toEqual({
        allowed: false,
        reason: 'invalid_plan'
      });
    });

    it('bloqueia ações desconhecidas no plano free', () => {
      const result = checkAccess({
        plan: 'free',
        action: 'unknown',
        usage: {}
      });

      expect(result).toEqual({
        allowed: false,
        reason: 'invalid_action'
      });
    });

    it('não altera os dados de entrada', () => {
      const usage = Object.freeze({
        diagnosticsCompleted: 0,
        weeklyQuestionsUsed: 5,
        requestedWeek: 1
      });

      checkAccess({
        plan: 'free',
        action: 'practice_question',
        usage
      });

      expect(usage).toEqual({
        diagnosticsCompleted: 0,
        weeklyQuestionsUsed: 5,
        requestedWeek: 1
      });
    });
  });
});