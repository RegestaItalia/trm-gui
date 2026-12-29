import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { satisfies } from 'semver';
import { AlertTriangle, ChevronDown, ChevronRight, Clock, FileSearch, RotateCcw, Settings2, type LucideIcon } from 'lucide-react';
import * as Icons from 'lucide-react';
import { useConnection } from '../state/ConnectionContext';
import { useCommand } from '../state/CommandContext';
import { useLogger } from '../state/LoggerContext';
import { ensureDashboardDataCacheKey, getDashboardCacheKey, requestDashboardData } from '../state/dashboardDataCache';
import { FloatingActionFooter } from '../components/FloatingActionFooter';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { ApplicationDependencyInfo, ApplicationInfo, CommandFieldMetadata, CommandMetadata } from '../../shared/ipc-types';

type FormValues = Record<string, unknown>;

const DASHBOARD_PACKAGE_MUTATION_COMMANDS = new Set([
  'publish',
  'install',
  'clean-install',
  'update',
  'import',
  'uninstall',
]);

interface CommandLocationState {
  showBackButton?: boolean;
  prefill?: FormValues;
  autoExecute?: boolean;
  showAutomaticExecutionConfirm?: boolean;
}

function isGuiRelevant(field: { guiRelevant?: boolean }): boolean {
  return field.guiRelevant !== false;
}

function commandIcon(name: string): LucideIcon {
  const icon = (Icons as unknown as Record<string, LucideIcon>)[name];
  return icon || FileSearch;
}

function initialFieldValue(field: CommandFieldMetadata): unknown {
  const defaultValue = field.guiDefaultValue !== undefined ? field.guiDefaultValue : field.defaultValue;
  if (field.control === 'checkbox' && field.negated && typeof defaultValue === 'boolean') {
    return !defaultValue;
  }
  if (field.control === 'file-picker') return '';
  if (defaultValue !== undefined) return defaultValue;
  if (field.control === 'checkbox') return false;
  if (field.control === 'multiselect') return [];
  return '';
}

function fieldValuesMatch(current: unknown, initial: unknown): boolean {
  if (Array.isArray(current) && Array.isArray(initial)) {
    return current.length === initial.length && current.every((value, index) => Object.is(value, initial[index]));
  }
  return Object.is(current, initial);
}

function normalizeValue(field: CommandFieldMetadata, value: unknown): unknown {
  if (field.control === 'checkbox' && field.negated && typeof value === 'boolean') {
    return !value;
  }
  if (field.control === 'number-input') {
    if (value === '' || value === undefined || value === null) return undefined;
    return Number(value);
  }
  return value;
}

// Inverse of normalizeValue for negated checkboxes: prefills (route state, args of a failed run)
// hold command args, while the form holds the "No ..." checkbox state.
function formValueFromArg(field: CommandFieldMetadata, value: unknown): unknown {
  if (field.control === 'checkbox' && field.negated && typeof value === 'boolean') {
    return !value;
  }
  return value;
}

function choiceValueFromString(field: CommandFieldMetadata, value: string): unknown {
  return field.choices?.find(choice => String(choice.value) === value)?.value ?? value;
}

function isFieldRequired(field: CommandFieldMetadata, commandId?: string): boolean {
  if (commandId === 'update' && field.name === 'package') return true;
  return field.required || field.control === 'file-picker' || (field.name === 'version' && field.defaultValue === 'latest');
}

function filePickerExtensions(field: CommandFieldMetadata): string[] | undefined {
  if (field.control !== 'file-picker' || typeof field.defaultValue !== 'string') return undefined;
  const extension = field.defaultValue.match(/\.([A-Za-z0-9]+)$/)?.[1];
  return extension ? [extension] : undefined;
}

function sanitizeGeneratedFileName(value: string): string {
  return value.replace(/[<>:"/\\|?*\u0000-\u001F]/g, '').trim();
}

function outputPickerDefaultName(
  field: CommandFieldMetadata,
  value: unknown,
  commandId?: string,
  values?: FormValues,
): string | undefined {
  if (field.control !== 'file-picker' || field.pickerType !== 'output') return undefined;
  if (typeof value === 'string' && value.trim()) {
    return value.split(/[\\/]/).filter(Boolean).pop();
  }
  if (commandId === 'cg3y' && typeof values?.transport === 'string' && values.transport.trim()) {
    return `${sanitizeGeneratedFileName(values.transport.toUpperCase())}.zip`;
  }
  if (commandId === 'pack' && typeof values?.package === 'string' && values.package.trim()) {
    return `${sanitizeGeneratedFileName(values.package)}.trm`;
  }
  return typeof field.defaultValue === 'string' && field.defaultValue.trim()
    ? field.defaultValue.split(/[\\/]/).filter(Boolean).pop()
    : undefined;
}

function hasRequiredValues(fields: CommandFieldMetadata[], values: FormValues, commandId?: string): boolean {
  return fields.every(field => {
    if (!isFieldRequired(field, commandId)) return true;
    const value = values[field.name];
    if (Array.isArray(value)) return value.length > 0;
    return value !== undefined && value !== null && String(value).trim() !== '';
  });
}

/**
 * An unticked "Private" is not a request to publish as public: it's left out, so that trm-core takes the
 * visibility from the latest release manifest, or asks for it on the first publish.
 */
function isVisibilityNotSet(field: CommandFieldMetadata, value: unknown, commandId?: string): boolean {
  return commandId === 'publish' && field.name === 'private' && value === false;
}

function buildCommandArgs(fields: CommandFieldMetadata[], values: FormValues, commandId?: string): FormValues {
  return fields.reduce<FormValues>((acc, field) => {
    const value = normalizeValue(field, values[field.name]);
    if (value === undefined || value === null) return acc;
    if (isVisibilityNotSet(field, value, commandId)) return acc;
    if (!field.required && typeof value === 'string' && value.trim() === '') return acc;
    if (!field.required && Array.isArray(value) && value.length === 0) return acc;
    acc[field.name] = value;
    return acc;
  }, {});
}

async function findExistingOutputFile(fields: CommandFieldMetadata[], args: FormValues): Promise<string | undefined> {
  for (const field of fields) {
    if (field.control !== 'file-picker' || field.pickerType !== 'output') continue;
    const value = args[field.name];
    if (typeof value !== 'string' || !value.trim()) continue;
    if (await window.electronAPI.fileExists(value)) return value;
  }
  return undefined;
}

function CommandField({
  field,
  value,
  commandId,
  values,
  disabled,
  onChange,
}: {
  field: CommandFieldMetadata;
  value: unknown;
  commandId?: string;
  values?: FormValues;
  disabled?: boolean;
  onChange: (value: unknown) => void;
}): JSX.Element {
  const id = `command-field-${field.name}`;
  const textValue = value === undefined || value === null ? '' : String(value);

  if (field.control === 'checkbox') {
    return (
      <div className="flex items-start gap-3 rounded-md border border-border bg-background/40 px-3 py-2">
        <input
          id={id}
          type="checkbox"
          checked={Boolean(value)}
          onChange={event => onChange(event.target.checked)}
          disabled={disabled}
          className="mt-0.5 size-4"
        />
        <div className="min-w-0 flex-1">
          <Label htmlFor={id} className="text-sm font-medium">
            {field.label}
          </Label>
          {field.description && <p className="mt-0.5 text-xs text-muted-foreground">{field.description}</p>}
        </div>
      </div>
    );
  }

  if (field.control === 'select') {
    return (
      <div className="space-y-1.5">
        <Label htmlFor={id}>
          {field.label} {isFieldRequired(field, commandId) && <span className="text-destructive">*</span>}
        </Label>
        <Select value={textValue} onValueChange={value => onChange(choiceValueFromString(field, value))} disabled={disabled}>
          <SelectTrigger id={id} className="w-full">
            <SelectValue placeholder={field.placeholder || 'Select a value'} />
          </SelectTrigger>
          <SelectContent>
            {(field.choices || []).map(choice => (
              <SelectItem key={String(choice.value)} value={String(choice.value)}>
                {choice.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {field.description && <p className="text-xs text-muted-foreground">{field.description}</p>}
      </div>
    );
  }

  if (field.control === 'multiselect') {
    const selected = Array.isArray(value) ? value.map(String) : [];
    return (
      <div className="space-y-2">
        <Label>
          {field.label} {isFieldRequired(field, commandId) && <span className="text-destructive">*</span>}
        </Label>
        <div className="grid gap-2 rounded-md border border-border bg-background/40 p-3">
          {(field.choices || []).map(choice => {
            const choiceValue = String(choice.value);
            return (
              <label key={choiceValue} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={selected.includes(choiceValue)}
                  disabled={disabled}
                  onChange={event => {
                    const nextValue = choiceValueFromString(field, choiceValue);
                    onChange(
                      event.target.checked
                        ? [...(Array.isArray(value) ? value : []), nextValue]
                        : (Array.isArray(value) ? value : []).filter(item => String(item) !== choiceValue)
                    );
                  }}
                  className="size-4"
                />
                {choice.label}
              </label>
            );
          })}
        </div>
        {field.description && <p className="text-xs text-muted-foreground">{field.description}</p>}
      </div>
    );
  }

  if (field.control === 'textarea') {
    return (
      <div className="space-y-1.5">
        <Label htmlFor={id}>
          {field.label} {isFieldRequired(field, commandId) && <span className="text-destructive">*</span>}
        </Label>
        <Textarea
          id={id}
          value={textValue}
          onChange={event => onChange(event.target.value)}
          placeholder={field.placeholder}
          disabled={disabled}
          rows={5}
        />
        {field.description && <p className="text-xs text-muted-foreground">{field.description}</p>}
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>
        {field.label} {isFieldRequired(field, commandId) && <span className="text-destructive">*</span>}
      </Label>
      <div className="flex gap-2">
        <Input
          id={id}
          type={field.control === 'password-input' ? 'password' : field.control === 'number-input' ? 'number' : 'text'}
          value={textValue}
          onChange={event => onChange(event.target.value)}
          placeholder={field.placeholder}
          disabled={disabled}
        />
        {field.control === 'file-picker' && (
          <Button
            type="button"
            variant="outline"
            disabled={disabled}
            onClick={async () => {
              const result = await window.electronAPI.pickFile({
                extensions: filePickerExtensions(field),
                pickerType: field.pickerType,
                defaultName: outputPickerDefaultName(field, value, commandId, values),
              });
              if (!result.canceled && result.filePath) onChange(result.filePath);
            }}
          >
            {field.pickerType === 'output' ? 'Folder' : 'Browse'}
          </Button>
        )}
      </div>
      {field.description && <p className="text-xs text-muted-foreground">{field.description}</p>}
    </div>
  );
}

export function CommandPage(): JSX.Element {
  const { commandId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [commands, setCommands] = useState<CommandMetadata[]>([]);
  const [values, setValues] = useState<FormValues>({});
  const [showOptionalValues, setShowOptionalValues] = useState(false);
  const [overwritePrompt, setOverwritePrompt] = useState<{ filePath: string; args: FormValues } | null>(null);
  const [automaticExecutionPromptOpen, setAutomaticExecutionPromptOpen] = useState(false);
  const [applicationInfo, setApplicationInfo] = useState<ApplicationInfo | null>(null);
  const autoExecuteTriggeredRef = useRef(false);
  const automaticExecutionPromptShownRef = useRef(false);
  const automaticExecutionDeclinedRef = useRef(false);
  const automaticExecutionConfirmedRef = useRef(false);
  const { isSystemConnected, registryName, systemName, systemType } = useConnection();
  const { commandState, failedCommandArgs, executeCommand } = useCommand();
  const { clear, recordDetachedSession } = useLogger();
  const commandStateFromRoute = (location.state || {}) as CommandLocationState;
  const showBackButton = Boolean(commandStateFromRoute.showBackButton);

  useEffect(() => {
    void window.electronAPI.getCommandMetadata().then(setCommands);
  }, []);

  useEffect(() => {
    void window.electronAPI.getApplicationInfo()
      .then(setApplicationInfo)
      .catch(() => undefined);
  }, [commandId, isSystemConnected]);

  const command = useMemo(
    () => commands.find(item => item.id === commandId),
    [commandId, commands]
  );

  const fields = useMemo(() => {
    if (!command) return [];
    return [
      ...command.arguments.filter(isGuiRelevant).sort((a, b) => a.position - b.position),
      ...command.options.filter(isGuiRelevant),
    ];
  }, [command]);

  const requiredFields = useMemo(() => fields.filter(field => isFieldRequired(field, command?.id)), [command?.id, fields]);
  const optionalFields = useMemo(() => fields.filter(field => !isFieldRequired(field, command?.id)), [command?.id, fields]);
  const failedPrefill = commandId ? failedCommandArgs[commandId] : undefined;
  const unmetTrmDependencies = useMemo<ApplicationDependencyInfo[]>(() => {
    if (!command?.requirements.requiresTrmDependencies) return [];
    return (applicationInfo?.systemDependencies ?? []).filter(dependency => {
      if (!dependency.installedVersion) return true;
      if (!dependency.requiredVersion) return false;
      try {
        return !satisfies(dependency.installedVersion, dependency.requiredVersion, { includePrerelease: true });
      } catch {
        return true;
      }
    });
  }, [applicationInfo?.systemDependencies, command?.requirements.requiresTrmDependencies]);

  useEffect(() => {
    if (!command) return;
    const nextValues = fields.reduce<FormValues>((acc, field) => {
      acc[field.name] = commandStateFromRoute.prefill && field.name in commandStateFromRoute.prefill
        ? formValueFromArg(field, commandStateFromRoute.prefill[field.name])
        : failedPrefill && field.name in failedPrefill
          ? formValueFromArg(field, failedPrefill[field.name])
        : initialFieldValue(field);
      return acc;
    }, {});
    setValues(nextValues);
    setShowOptionalValues(optionalFields.some(field => failedPrefill && field.name in failedPrefill));
  }, [command, commandStateFromRoute.prefill, failedPrefill, fields, optionalFields]);

  useLayoutEffect(() => {
    autoExecuteTriggeredRef.current = false;
    automaticExecutionPromptShownRef.current = false;
    automaticExecutionDeclinedRef.current = false;
    automaticExecutionConfirmedRef.current = false;
    setAutomaticExecutionPromptOpen(false);
  }, [commandId, commandStateFromRoute.autoExecute, commandStateFromRoute.prefill, commandStateFromRoute.showAutomaticExecutionConfirm]);

  const hasAllRequiredValues = hasRequiredValues(fields, values, command?.id);
  const Icon = command ? commandIcon(command.icon) : FileSearch;
  const isExecuting = commandState.status === 'running' || commandState.status === 'waiting-question';
  const missingConnection = Boolean(command?.requirements.requiresConnection && !isSystemConnected);
  const missingRegistry = Boolean(command?.requirements.requiresRegistry && !registryName);
  const trmDependencyInfoPending = Boolean(command?.requirements.requiresTrmDependencies && !applicationInfo);
  const updatePackageValue = Object.prototype.hasOwnProperty.call(values, 'package')
    ? values.package
    : commandStateFromRoute.prefill?.package;
  const isUpdatingUnmetTrmDependency = Boolean(
    command?.id === 'update'
    && typeof updatePackageValue === 'string'
    && unmetTrmDependencies.some(dependency => dependency.name === updatePackageValue.trim())
  );
  const missingTrmDependencies = unmetTrmDependencies.length > 0 && !isUpdatingUnmetTrmDependency;
  const isBlocked = Boolean(missingConnection || missingRegistry || trmDependencyInfoPending || missingTrmDependencies || isExecuting);
  const canExecute = !isBlocked && hasAllRequiredValues;
  const hasChangedValues = fields.some(field => (
    Object.prototype.hasOwnProperty.call(values, field.name)
    && !fieldValuesMatch(values[field.name], initialFieldValue(field))
  ));

  const runCommandWithArgs = useCallback(async (args: FormValues) => {
    if (!command) return;
    clear();
    const result = await executeCommand(command.id, args);
    if (result.success && DASHBOARD_PACKAGE_MUTATION_COMMANDS.has(command.id)) {
      // Go through the cache: it drops the outdated rows now and the dashboard waits for this read.
      ensureDashboardDataCacheKey(getDashboardCacheKey(systemName, systemType));
      const refreshResult = await requestDashboardData(true);
      if (refreshResult.logSessionId || refreshResult.logFilePath) {
        recordDetachedSession('Refresh Dashboard', {
          logSessionId: refreshResult.logSessionId,
          logFilePath: refreshResult.logFilePath,
        }, refreshResult.connected ? 'completed' : 'error');
      }
    }
  }, [clear, command, executeCommand, recordDetachedSession, systemName, systemType]);

  const handleExecute = useCallback(async () => {
    if (!command) return;
    const args = buildCommandArgs(fields, values, command.id);
    const existingOutputFile = await findExistingOutputFile(fields, args);
    if (existingOutputFile) {
      setOverwritePrompt({ filePath: existingOutputFile, args });
      return;
    }
    await runCommandWithArgs(args);
  }, [command, fields, runCommandWithArgs, values]);

  useLayoutEffect(() => {
    if (!command) return;
    if (autoExecuteTriggeredRef.current) return;
    if (automaticExecutionPromptOpen || automaticExecutionDeclinedRef.current) return;
    if (!hasAllRequiredValues || isExecuting || missingConnection || missingRegistry || trmDependencyInfoPending || missingTrmDependencies || overwritePrompt) return;

    const shouldAutoExecute = commandStateFromRoute.autoExecute || fields.length === 0;
    if (!shouldAutoExecute) return;
    if (commandStateFromRoute.showAutomaticExecutionConfirm && !automaticExecutionPromptShownRef.current) {
      automaticExecutionPromptShownRef.current = true;
      setAutomaticExecutionPromptOpen(true);
      return;
    }
    autoExecuteTriggeredRef.current = true;
    void handleExecute();
  }, [
    command,
    commandStateFromRoute.autoExecute,
    commandStateFromRoute.showAutomaticExecutionConfirm,
    fields,
    handleExecute,
    hasAllRequiredValues,
    isExecuting,
    missingConnection,
    missingRegistry,
    trmDependencyInfoPending,
    missingTrmDependencies,
    automaticExecutionPromptOpen,
    overwritePrompt,
  ]);

  const hideCommandContent = Boolean(command && automaticExecutionPromptOpen);

  if (!command) {
    return (
      <div className="mx-auto max-w-2xl space-y-3">
        <h2 className="text-xl font-semibold tracking-tight">Command unavailable</h2>
        <p className="text-sm text-muted-foreground">This command is not available in the metadata catalog.</p>
      </div>
    );
  }

  if (hideCommandContent) {
    return (
      <div className={showBackButton ? 'flex h-full min-h-0 flex-col' : 'mx-auto max-w-2xl space-y-5'}>
        <Dialog
          open={automaticExecutionPromptOpen}
          onOpenChange={open => {
            setAutomaticExecutionPromptOpen(open);
            if (!open && !automaticExecutionConfirmedRef.current) {
              automaticExecutionDeclinedRef.current = true;
              navigate(-1);
            }
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Confirm?</DialogTitle>
              <DialogDescription>
                Do you want to run "{command.title}"?
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => {
                  automaticExecutionDeclinedRef.current = true;
                  setAutomaticExecutionPromptOpen(false);
                  navigate(-1);
                }}
              >
                Cancel
              </Button>
              <Button
                onClick={async () => {
                  automaticExecutionConfirmedRef.current = true;
                  autoExecuteTriggeredRef.current = true;
                  setAutomaticExecutionPromptOpen(false);
                  await handleExecute();
                }}
              >
                Run
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    );
  }

  return (
    <div className={showBackButton ? 'flex h-full min-h-0 flex-col' : 'mx-auto max-w-2xl space-y-5 pb-20'}>
      <div className={showBackButton ? 'mx-auto mb-5 flex w-full max-w-2xl shrink-0 items-start gap-3' : 'flex items-start gap-3'}>
        <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
          <Icon size={18} />
        </span>
        <div className="min-w-0">
          <h2 className="text-xl font-semibold tracking-tight">{command.title}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{command.description}</p>
        </div>
      </div>

      <div className={showBackButton ? 'min-h-0 flex-1 overflow-auto pb-20' : 'contents'}>
        <div className={showBackButton ? 'mx-auto max-w-2xl space-y-2' : 'space-y-2'}>

      {missingConnection && (
        <div className="flex items-center gap-2 rounded-md border border-amber-300/60 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:bg-amber-950/20 dark:text-amber-300">
          <AlertTriangle size={16} />
          Connect to an SAP system to use this command.
        </div>
      )}

      {missingRegistry && (
        <div className="flex items-center gap-2 rounded-md border border-amber-300/60 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:bg-amber-950/20 dark:text-amber-300">
          <AlertTriangle size={16} />
          Select a registry to use this command.
        </div>
      )}

      {missingTrmDependencies && (
        <div className="flex items-start gap-2 rounded-md border border-amber-300/60 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:bg-amber-950/20 dark:text-amber-300">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          <div>
            <p>Update or install the required TRM system dependencies before using this command:</p>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              {unmetTrmDependencies.map(dependency => (
                <li key={dependency.name}>
                  <span className="font-medium">{dependency.name}</span>
                  {' — '}
                  required {dependency.requiredVersion ?? 'any version'}
                  {dependency.installedVersion ? `; installed ${dependency.installedVersion}` : ''}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      <div className="glass-card rounded-md p-4">
        {requiredFields.length > 0 ? (
          <div className="space-y-4">
            {requiredFields.map(field => (
              <CommandField
                key={`${field.kind}-${field.name}`}
                field={field}
                value={values[field.name]}
                commandId={command.id}
                values={values}
                disabled={isBlocked}
                onChange={value => setValues(current => ({ ...current, [field.name]: value }))}
              />
            ))}
          </div>
        ) : fields.length > 0 ? (
          <p className="text-sm text-muted-foreground">No required values.</p>
        ) : (
          <p className="text-sm text-muted-foreground">This command does not need input.</p>
        )}
      </div>

      {optionalFields.length > 0 && (
        <div className="rounded-md border bg-card">
          <button
            type="button"
            className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-accent/50"
            onClick={() => setShowOptionalValues(v => !v)}
            aria-expanded={showOptionalValues}
          >
            <span className="shrink-0 rounded p-0.5 text-muted-foreground">
              {showOptionalValues ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            </span>
            <Settings2 size={14} className="shrink-0 text-muted-foreground" />
            <span className="flex-1 text-sm font-medium">Optional values</span>
            <span className="text-xs text-muted-foreground">{optionalFields.length} fields</span>
          </button>
          {showOptionalValues && (
            <div className="space-y-4 border-t px-3 py-3">
              {optionalFields.map(field => (
                <CommandField
                  key={`${field.kind}-${field.name}`}
                  field={field}
                  value={values[field.name]}
                  commandId={command.id}
                  values={values}
                  disabled={isBlocked}
                  onChange={value => setValues(current => ({ ...current, [field.name]: value }))}
                />
              ))}
            </div>
          )}
        </div>
      )}

      <Dialog
        open={automaticExecutionPromptOpen}
        onOpenChange={open => {
          setAutomaticExecutionPromptOpen(open);
          if (!open && !automaticExecutionConfirmedRef.current) {
            automaticExecutionDeclinedRef.current = true;
            navigate(-1);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm?</DialogTitle>
            <DialogDescription>
              Do you want to run "{command.title}"?
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                automaticExecutionDeclinedRef.current = true;
                setAutomaticExecutionPromptOpen(false);
                navigate(-1);
              }}
            >
              Cancel
            </Button>
            <Button
              onClick={async () => {
                automaticExecutionConfirmedRef.current = true;
                autoExecuteTriggeredRef.current = true;
                setAutomaticExecutionPromptOpen(false);
                await handleExecute();
              }}
            >
              run
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(overwritePrompt)} onOpenChange={open => {
        if (!open) setOverwritePrompt(null);
      }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Overwrite file?</DialogTitle>
            <DialogDescription>
              A file already exists at {overwritePrompt?.filePath}. Continuing will replace it.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOverwritePrompt(null)}>
              Cancel
            </Button>
            <Button
              onClick={async () => {
                const args = overwritePrompt?.args;
                setOverwritePrompt(null);
                if (args) await runCommandWithArgs(args);
              }}
            >
              Overwrite
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

        </div>
      </div>
      <FloatingActionFooter onBack={showBackButton ? () => navigate(-1) : undefined}>
        <div className="flex items-center gap-2">
          {hasChangedValues && (
            <Button
              type="button"
              variant="outline"
              disabled={isExecuting}
              onClick={() => {
                setValues(fields.reduce<FormValues>((defaults, field) => {
                  defaults[field.name] = initialFieldValue(field);
                  return defaults;
                }, {}));
                setShowOptionalValues(false);
              }}
            >
              <RotateCcw size={16} />
              Restore defaults
            </Button>
          )}
          <Button type="button" onClick={handleExecute} disabled={!canExecute}>
            <Clock size={16} />
            {isExecuting ? 'Running...' : 'Execute'}
          </Button>
        </div>
      </FloatingActionFooter>
    </div>
  );
}
