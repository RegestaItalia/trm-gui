import { GuiInquirer } from './GuiInquirer';
import { GuiLogger } from './GuiLogger';

let _inquirer: GuiInquirer | null = null;
let _logger: GuiLogger | null = null;
let _startupDone = false;

export class CancellationError extends Error {
  constructor() {
    super('Action cancelled by user');
    this.name = 'CancellationError';
  }
}

export function setGuiInquirer(inq: GuiInquirer): void { _inquirer = inq; }
export function getGuiInquirer(): GuiInquirer | null { return _inquirer; }
export function setGuiLogger(log: GuiLogger): void { _logger = log; }
export function getGuiLogger(): GuiLogger | null { return _logger; }
export function setStartupDone(v: boolean): void { _startupDone = v; }
export function isStartupDone(): boolean { return _startupDone; }
