/**
 * @file What the KI script uses for this ticket: € limit, model, effort (t121)
 * @description One row above the Sessions table (desktop) and above the report
 * (mobile). All fields are optional; empty = the general value of ki.json.
 * The € limit and the token number are two views of one value (Q.2 C): typing
 * in one computes the other at once. Only the € amount is stored, because the
 * script stops by €; the token number counts all four token kinds in this
 * ticket's mix at the price of the chosen model (src/lib/ki-limit.ts).
 * The Model list names the price of every model (Q.5).
 *
 * @functions
 *  → KiRunSettings: the row with the four fields
 * @exports KiRunSettings
 */

import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DEFAULT_EUR_LIMIT, EFFORT_LEVELS, eurPerToken, eurToTokens, parseEffort, parseEurLimit, tokensToEur } from '../lib/ki-limit';
import { priceFor, SELECTABLE_MODELS } from '../lib/pricing';
import { formatModelName, parseSessions, parseTokenLimit } from '../lib/sessions';
import type { TaskFrontmatter } from '../lib/types';

interface KiRunSettingsProps {
  frontmatter: TaskFrontmatter;
  /** "Euro per US dollar" from Settings. */
  eurPerUsd?: number;
  disabled?: boolean;
  onChange: (key: 'eur_limit' | 'model' | 'effort', value: number | string | undefined) => void;
}

const FIELD = 'rounded border border-border bg-bg-2 px-2 py-1 text-[12px] text-fg tabular-nums';

/** 📖 Whole thousands without separators: "1946k" reads the same in every language and is accepted back. */
function tokenText(tokens: number): string {
  return tokens >= 1000 ? `${Math.round(tokens / 1000)}k` : String(tokens);
}

export function KiRunSettings({ frontmatter, eurPerUsd, disabled, onChange }: KiRunSettingsProps) {
  const { t, i18n } = useTranslation();
  const limit = parseEurLimit(frontmatter.eur_limit);
  const model = typeof frontmatter.model === 'string' ? frontmatter.model.trim() : '';
  const effort = parseEffort(frontmatter.effort) ?? '';
  const sessions = parseSessions(frontmatter.sessions);
  // 📖 Without an own model: the one that worked here last, else the newest Opus.
  const priceModel = model || sessions[sessions.length - 1]?.model || 'claude-opus-5-6';
  const perToken = eurPerToken(sessions, priceModel, eurPerUsd);

  const language = i18n.language || 'en';
  const eurText = (eur: number | undefined) => eur === undefined ? ''
    : new Intl.NumberFormat(language, { maximumFractionDigits: 2, useGrouping: false }).format(eur);
  const tokensOf = (eur: number | undefined) => eur === undefined ? '' : tokenText(eurToTokens(eur, perToken));

  const [eur, setEur] = useState(eurText(limit));
  const [tokens, setTokens] = useState(tokensOf(limit));
  useEffect(() => {
    setEur(eurText(limit));
    setTokens(tokensOf(limit));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [limit, perToken, language]);

  const typeEur = (text: string) => {
    setEur(text);
    setTokens(tokensOf(parseEurLimit(text)));
  };
  const typeTokens = (text: string) => {
    setTokens(text);
    const count = parseTokenLimit(text);
    setEur(count === undefined ? '' : eurText(tokensToEur(count, perToken)));
  };
  const commit = () => {
    const next = parseEurLimit(eur);
    if (next !== limit) onChange('eur_limit', next);
    setEur(eurText(next));
    setTokens(tokensOf(next));
  };
  const enter = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') event.currentTarget.blur();
  };

  const models: string[] = [...SELECTABLE_MODELS];
  if (model && !models.includes(model)) models.push(model);
  const modelLabel = (id: string) => {
    const p = priceFor(id);
    return p ? `${formatModelName(id)} (${p.input} $ / ${p.output} $ / ${p.cacheRead} $)` : formatModelName(id);
  };
  const general = t('kiRun.general', 'general (ki.json)');

  return (
    <div data-ki-run>
      <div className="mb-2 text-[12px] font-semibold uppercase tracking-wider text-fg-muted">
        {t('kiRun.title', 'AI run')}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[12px] text-fg-muted">
        <label className="flex items-center gap-2" title={t('kiRun.limitHint', {
          defaultValue: 'Sum of all sessions of this ticket. No start from this amount on; a run in progress is stopped at twice the amount. Empty: the general limit, {{eur}} € unless ki.json sets another.',
          eur: DEFAULT_EUR_LIMIT,
        })}>
          {t('kiRun.limit', 'Limit €')}
          <input
            data-ki-eur type="text" inputMode="decimal" className={`${FIELD} w-20`}
            value={eur} readOnly={disabled} placeholder={t('kiRun.generalShort', 'general')}
            onChange={e => typeEur(e.target.value)} onBlur={commit} onKeyDown={enter}
          />
        </label>
        <label className="flex items-center gap-2" title={t('kiRun.tokensHint', 'Computed from the € limit: all four token kinds together, in the mix of this ticket, at the price of the model. The script stops by €.')}>
          {t('kiRun.tokens', '≈ tokens')}
          <input
            data-ki-tokens type="text" className={`${FIELD} w-24`}
            value={tokens} readOnly={disabled} placeholder={t('kiRun.generalShort', 'general')}
            onChange={e => typeTokens(e.target.value)} onBlur={commit} onKeyDown={enter}
          />
        </label>
        <label className="flex items-center gap-2" title={t('kiRun.modelHint', 'Price per million tokens: input / output / cache read')}>
          {t('kiRun.model', 'Model')}
          <select data-ki-model className={FIELD} value={model} disabled={disabled} onChange={e => onChange('model', e.target.value || undefined)}>
            <option value="">{general}</option>
            {models.map(id => <option key={id} value={id}>{modelLabel(id)}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2">
          {t('kiRun.effort', 'Effort')}
          <select data-ki-effort className={FIELD} value={effort} disabled={disabled} onChange={e => onChange('effort', e.target.value || undefined)}>
            <option value="">{general}</option>
            {EFFORT_LEVELS.map(level => <option key={level} value={level}>{level}</option>)}
          </select>
        </label>
      </div>
    </div>
  );
}
