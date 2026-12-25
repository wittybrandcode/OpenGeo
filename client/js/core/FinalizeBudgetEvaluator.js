/** Finalize Controller — Budget & 4K Preflight Evaluator Mixin (Ring 1: 04-finalize-render) */
(function () {
  'use strict';

  const FinalizeBudgetEvaluator = {
  async evaluateFinalizeBudget(plan, snapshot, options = {}) {
    let budgetConfig = null;
    try {
      const appCfg = this.app && this.app.config;
      if (appCfg && (appCfg.preflight || appCfg.fourK)) {
        budgetConfig = appCfg;
      } else if (typeof require !== 'undefined') {
        const path = require('path');
        const fs = require('fs');
        const candidates = [];
        try {
          if (typeof CSInterface !== 'undefined') {
            const cs = new CSInterface();
            let extPath = cs.getSystemPath(SystemPath.EXTENSION);
            if (extPath) {
              extPath = decodeURIComponent(String(extPath).replace(/^file:\/\//i, ''));
              if (/^\/[A-Za-z]:/.test(extPath)) extPath = extPath.slice(1);
              candidates.push(path.join(extPath, 'config', 'performance-budgets.json'));
            }
          }
        } catch (_csErr) {}
        if (typeof __dirname === 'string' && __dirname) {
          candidates.push(
            path.resolve(__dirname, '../../../config/performance-budgets.json'),
            path.resolve(__dirname, '../../config/performance-budgets.json'),
            path.resolve(__dirname, '../config/performance-budgets.json')
          );
        }
        if (typeof process !== 'undefined' && typeof process.cwd === 'function') {
          candidates.push(
            path.resolve(process.cwd(), 'config/performance-budgets.json'),
            path.resolve(process.cwd(), '../config/performance-budgets.json')
          );
        }
        for (const c of candidates) {
          if (fs.existsSync(c)) {
            budgetConfig = JSON.parse(fs.readFileSync(c, 'utf8'));
            break;
          }
        }
      }
    } catch (_e) {
      /* budget config read fallback */
    }

    const preflight = (budgetConfig && budgetConfig.preflight) || {};
    const defaultFourKBudgets = { normal: 2500, high: 9000, ultra: 25000 };
    const fourKConfig = (budgetConfig && budgetConfig.fourK) || { tileBudgetByQuality: defaultFourKBudgets };
    const tileBudgets = fourKConfig.tileBudgetByQuality || defaultFourKBudgets;
    const is4K = snapshot && snapshot.composition && (snapshot.composition.width >= 3840 || snapshot.composition.height >= 2160);
    const quality = (snapshot && snapshot.quality) || 'normal';

    let softLimit = (preflight.uniqueDownloadCacheMisses && preflight.uniqueDownloadCacheMisses.soft) || 2500;
    let hardLimit = (preflight.uniqueDownloadCacheMisses && preflight.uniqueDownloadCacheMisses.hard) || 20000;

    if (is4K && tileBudgets[quality]) {
      softLimit = tileBudgets[quality];
      hardLimit = Math.max(hardLimit, tileBudgets.ultra || 25000);
    }

    const estimatedDownloads = (plan && plan.length) || 0;
    let userConfirmed = (options && options.userConfirmed === true) || (snapshot && snapshot.userConfirmed === true);

    if (estimatedDownloads > hardLimit) {
      const error = new Error(`Finalize requires ${estimatedDownloads} tiles, exceeding the hard budget limit of ${hardLimit}.`);
      error.code = 'FINALIZE_HARD_BUDGET_EXCEEDED';
      throw error;
    }

    if (estimatedDownloads > softLimit && !userConfirmed) {
      if (this.app && this.app.dialog && typeof this.app.dialog.confirm === 'function') {
        const estMB = (estimatedDownloads * 0.15).toFixed(1);
        const confirmed = await this.app.dialog.confirm({
          title: 'Finalize Download Budget',
          message: `This finalize plan requires downloading ${estimatedDownloads.toLocaleString()} tiles (exceeds the soft limit of ${softLimit.toLocaleString()} tiles).\n\nEstimated download size: ~${estMB} MB.\n\nDo you want to proceed with downloading these tiles?`,
          confirmLabel: 'Proceed with Download',
          cancelLabel: 'Cancel'
        });
        if (confirmed) {
          userConfirmed = true;
          if (options && typeof options === 'object' && !Object.isFrozen(options)) {
            options.userConfirmed = true;
          }
          if (snapshot && typeof snapshot === 'object' && !Object.isFrozen(snapshot)) {
            snapshot.userConfirmed = true;
          }
        } else {
          const cancelError = new Error('Finalize cancelled by user.');
          cancelError.code = 'FINALIZE_USER_CANCELLED';
          throw cancelError;
        }
      }
    }

    if (estimatedDownloads > softLimit && !userConfirmed) {
      if (typeof globalEventBus !== 'undefined') {
        globalEventBus.emit('ui:status', {
          message: `Finalize: plan (${estimatedDownloads} tiles) exceeds softLimit of ${softLimit}; user confirmation required.`,
          isError: true
        });
      }
      const confirmError = new Error(`Finalize plan of ${estimatedDownloads} tiles exceeds softLimit of ${softLimit} and requires user confirmation or approval.`);
      confirmError.code = 'FINALIZE_SOFT_BUDGET_UNCONFIRMED';
      confirmError.softLimit = softLimit;
      confirmError.estimatedDownloads = estimatedDownloads;
      throw confirmError;
    }

    return { estimatedDownloads, softLimit, hardLimit, userConfirmed };
  }
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { FinalizeBudgetEvaluator };
  }
  if (typeof window !== 'undefined') {
    window.FinalizeBudgetEvaluator = FinalizeBudgetEvaluator;
  }
})();
