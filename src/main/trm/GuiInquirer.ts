import { normalizeUiValue, toUiDescriptor, validateUiValue } from 'trm-commons';
import type { IInquirer, QuestionUi, ValueHelp, ValueHelpContext, ValueHelpPage } from 'trm-commons';
import type { BrowserWindow } from 'electron';
import { IPC_CHANNELS } from '../../shared/ipc-types';
import type { WireQuestion, WireQuestionDetails } from '../../shared/ipc-types';

/** Keeps the serializable parts of the question details; nothing to show gives undefined. */
function toWireDetails(details: any): WireQuestionDetails | undefined {
  if (!details || typeof details !== 'object') return undefined;
  const wire: WireQuestionDetails = {};
  if (typeof details.title === 'string' && details.title.trim()) wire.title = details.title;
  if (typeof details.text === 'string' && details.text.trim()) wire.text = details.text;
  const table = details.table;
  if (table && Array.isArray(table.header) && Array.isArray(table.data) && table.data.length > 0) {
    wire.table = {
      header: table.header.map((column: unknown) => String(column ?? '')),
      data: table.data.map((row: unknown) => (Array.isArray(row) ? row : []).map(cell => (cell === undefined || cell === null ? '' : String(cell)))),
    };
  }
  return wire.text || wire.table ? wire : undefined;
}

let idCounter = 0;
function nextId(): string {
  return `inq-${Date.now()}-${++idCounter}`;
}

interface PendingPrompt {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timeout: NodeJS.Timeout;
  validate?: (value: unknown) => boolean | string | Promise<boolean | string>;
  filter?: (value: unknown) => unknown | Promise<unknown>;
  required?: boolean;
  ui?: QuestionUi;
  valueHelpIds: string[];
}

export class GuiInquirer implements IInquirer {
  private prefix = '';
  private pending = new Map<string, PendingPrompt>();
  private sourceCallbacks = new Map<string, (term?: string) => Promise<unknown[]>>();
  private valueHelps = new Map<string, ValueHelp>();
  private readonly PROMPT_TIMEOUT_MS = 300_000;

  constructor(private browserWindow: BrowserWindow) {}

  isUi(): boolean {
    return true;
  }

  async prompt(arg1: unknown): Promise<unknown> {
    const questions = Array.isArray(arg1) ? arg1 : [arg1];
    const answers: Record<string, unknown> = {};

    for (const question of questions) {
      const q = question as any;
      const shouldPrompt = await this.shouldPrompt(q, answers);
      if (!shouldPrompt) continue;

      const resolvedQuestion = await this.resolveDynamicQuestionValues(q, answers);
      const normalizedQuestion = this.normalizeQuestion(resolvedQuestion);
      const answer = await this.promptOne(normalizedQuestion, answers);
      if (normalizedQuestion.name) answers[normalizedQuestion.name] = answer;
    }

    return answers;
  }

  private async shouldPrompt(question: any, answers: Record<string, unknown>): Promise<boolean> {
    if (question?.when === undefined) return true;
    if (typeof question.when === 'boolean') return question.when;
    if (typeof question.when === 'function') return Boolean(await this.runQuestionFunction(question.when, [answers]));
    return Boolean(question.when);
  }

  private async resolveDynamicQuestionValues(question: any, answers: Record<string, unknown>): Promise<any> {
    const resolved = { ...question };

    if (typeof resolved.message === 'function') {
      resolved.message = await this.runQuestionFunction(resolved.message, [answers]);
    }

    if (typeof resolved.default === 'function') {
      resolved.default = await this.runQuestionFunction(resolved.default, [answers]);
    }

    if (typeof resolved.choices === 'function') {
      resolved.choices = await this.runQuestionFunction(resolved.choices, [answers]);
    }

    return resolved;
  }

  private async runQuestionFunction(fn: (...args: any[]) => unknown, args: unknown[]): Promise<unknown> {
    let asyncRequested = false;
    let settled = false;
    let resolveAsync: (value: unknown) => void = () => undefined;
    let rejectAsync: (err: unknown) => void = () => undefined;

    const asyncResult = new Promise<unknown>((resolve, reject) => {
      resolveAsync = resolve;
      rejectAsync = reject;
    });

    const context = {
      async: () => {
        asyncRequested = true;
        return (...callbackArgs: unknown[]) => {
          if (settled) return;
          settled = true;
          if (callbackArgs.length > 1) {
            const [errOrValue, value] = callbackArgs;
            if (errOrValue) rejectAsync(errOrValue);
            else resolveAsync(value);
            return;
          }
          resolveAsync(callbackArgs[0]);
        };
      },
    };

    const result = fn.apply(context, args);
    if (asyncRequested) return asyncResult;
    return await result;
  }

  private normalizeQuestion(question: any): any {
    const normalized = { ...question };

    if (normalized.type === 'list') {
      normalized.choices = this.sortDefaultFirst(normalized.choices, normalized.default);
    }

    return normalized;
  }

  private sortDefaultFirst(choices: unknown[] | undefined, defaultValue: unknown): unknown[] | undefined {
    if (!choices || defaultValue === undefined) return choices;
    return [...choices].sort((a: any, b: any) => {
      const aValue = typeof a === 'string' ? a : a.value;
      const bValue = typeof b === 'string' ? b : b.value;
      return Object.is(aValue, defaultValue) ? -1 : Object.is(bValue, defaultValue) ? 1 : 0;
    });
  }

  private async promptOne(question: any, answers: Record<string, unknown>): Promise<unknown> {
    const id = nextId();

    if (typeof question.source === 'function') {
      this.sourceCallbacks.set(id, question.source);
    }

    // questions asked in the main process carry value help handlers: questions from the worker carry descriptors only
    const valueHelpIds: string[] = [];
    const register = (valueHelp: ValueHelp): string => {
      if (typeof valueHelp.handler !== 'function') return (valueHelp as any).id;
      const valueHelpId = `${id}-vh-${valueHelpIds.length + 1}`;
      this.valueHelps.set(valueHelpId, valueHelp);
      valueHelpIds.push(valueHelpId);
      return valueHelpId;
    };
    const ui = question.ui ? toUiDescriptor(question.ui, register) : undefined;
    const valueHelp = question.valueHelp
      ? { id: register(question.valueHelp), key: question.valueHelp.key, columns: question.valueHelp.columns }
      : undefined;

    const wire: WireQuestion = {
      id,
      question: {
        type: question.type || 'input',
        message: `${this.prefix}${question.message || ''}`,
        name: question.name || id,
        default: question.default,
        choices: question.choices?.map((c: any) =>
          typeof c === 'string'
            ? { name: c, value: c }
            : { name: c.name ?? String(c.value), value: c.value ?? c.name }
        ),
        pageSize: question.pageSize,
        required: question.required,
        hasSource: typeof question.source === 'function',
        ui,
        valueHelp,
        details: toWireDetails(question.details),
      },
    };

    this.browserWindow.webContents.send(IPC_CHANNELS.INQUIRER_QUESTION, wire);

    return new Promise<unknown>((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pending.delete(id);
        this.sourceCallbacks.delete(id);
        valueHelpIds.forEach(valueHelpId => this.valueHelps.delete(valueHelpId));
        reject(new Error(`Question "${question.name}" timed out`));
      }, this.PROMPT_TIMEOUT_MS);

      this.pending.set(id, {
        resolve,
        reject,
        timeout,
        validate: typeof question.validate === 'function'
          ? (value: unknown) => this.runQuestionFunction(question.validate, [value, answers]) as Promise<boolean | string>
          : undefined,
        filter: typeof question.filter === 'function'
          ? (value: unknown) => this.runQuestionFunction(question.filter, [value, answers])
          : undefined,
        required: Boolean(question.required),
        ui: question.ui,
        valueHelpIds,
      });
    });
  }

  async resolvePrompt(id: string, answer: unknown): Promise<void> {
    const pending = this.pending.get(id);
    if (!pending) return;

    if (pending.ui) {
      answer = normalizeUiValue(pending.ui, answer);
      const uiValidationResult = await validateUiValue(pending.ui, answer);
      if (uiValidationResult !== true) {
        this.browserWindow.webContents.send(IPC_CHANNELS.INQUIRER_VALIDATION_ERROR, { id, message: uiValidationResult });
        return;
      }
    }

    if (pending.required && (answer === undefined || answer === null || answer === '' || (Array.isArray(answer) && answer.length === 0))) {
      this.browserWindow.webContents.send(IPC_CHANNELS.INQUIRER_VALIDATION_ERROR, {
        id,
        message: 'This field is required',
      });
      return;
    }

    if (pending.validate) {
      try {
        const validationResult = await pending.validate(answer);
        if (validationResult !== true) {
          const msg = typeof validationResult === 'string' ? validationResult : 'Invalid value';
          this.browserWindow.webContents.send(IPC_CHANNELS.INQUIRER_VALIDATION_ERROR, { id, message: msg });
          return;
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Validation error';
        this.browserWindow.webContents.send(IPC_CHANNELS.INQUIRER_VALIDATION_ERROR, { id, message: msg });
        return;
      }
    }

    if (pending.filter) {
      answer = await pending.filter(answer);
    }

    clearTimeout(pending.timeout);
    this.pending.delete(id);
    this.sourceCallbacks.delete(id);
    pending.valueHelpIds.forEach(valueHelpId => this.valueHelps.delete(valueHelpId));
    this.browserWindow.webContents.send(IPC_CHANNELS.INQUIRER_RESOLVED, { id });
    pending.resolve(answer);
  }

  async rejectPrompt(id: string, error: Error): Promise<void> {
    const pending = this.pending.get(id);
    if (!pending) return;
    clearTimeout(pending.timeout);
    this.pending.delete(id);
    this.sourceCallbacks.delete(id);
    pending.valueHelpIds.forEach(valueHelpId => this.valueHelps.delete(valueHelpId));
    pending.reject(error);
  }

  async handleSearch(id: string, term: string): Promise<{ results: Array<{ name: string; value: unknown }> }> {
    const source = this.sourceCallbacks.get(id);
    if (!source) return { results: [] };

    const results = await source(term || undefined);
    return {
      results: results.map((r: any) =>
        typeof r === 'string'
          ? { name: r, value: r }
          : { name: r.name ?? String(r.value), value: r.value ?? r.name }
      ),
    };
  }

  hasValueHelp(valueHelpId: string): boolean {
    return this.valueHelps.has(valueHelpId);
  }

  async handleValueHelp(valueHelpId: string, ctx: ValueHelpContext): Promise<ValueHelpPage> {
    const valueHelp = this.valueHelps.get(valueHelpId);
    if (!valueHelp) throw new Error('Value help is no longer available');
    return valueHelp.handler(ctx);
  }

  setPrefix(text: string): void {
    this.prefix = text;
    this.browserWindow.webContents.send(IPC_CHANNELS.INQUIRER_PREFIX, { prefix: text, action: 'set' });
  }

  removePrefix(): void {
    this.prefix = '';
    this.browserWindow.webContents.send(IPC_CHANNELS.INQUIRER_PREFIX, { prefix: '', action: 'remove' });
  }

  getPrefix(): string {
    return this.prefix;
  }
}
