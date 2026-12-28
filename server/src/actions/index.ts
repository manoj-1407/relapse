import { ACTION_BY_ID } from '../catalog.js';
import type { Incident } from '../types.js';

/**
 * Action adapters describe *how* a chosen remediation would be carried out.
 * Nothing here executes anything: the default `simulated` adapter reports what
 * the decision means, and `dryRunKubectl` prints the equivalent kubectl command
 * so an operator can copy it. Executing remediation against live infrastructure
 * is explicitly out of scope for Relapse.
 */
export type ActionAdapterId = 'simulated' | 'dryRunKubectl';

export interface ActionPlan {
  adapter: ActionAdapterId;
  action: string;
  /** The command a human could run. Always a dry run; never dispatched. */
  command: string | null;
  simulated: boolean;
  note: string;
}

const ADAPTER_IDS: ActionAdapterId[] = ['simulated', 'dryRunKubectl'];

export function isActionAdapter(value: string): value is ActionAdapterId {
  return (ADAPTER_IDS as string[]).includes(value);
}

/** A best-effort kubectl equivalent for the common actions, for dry-run only. */
function kubectlCommand(action: string, incident: Incident): string | null {
  const ns = `relapse-${incident.serviceId}`;
  const deployment = `deployment/${incident.serviceId}`;
  switch (action) {
    case 'restart_pods': return `kubectl -n ${ns} rollout restart ${deployment}`;
    case 'scale_replicas': return `kubectl -n ${ns} scale ${deployment} --replicas=+1`;
    case 'rollback_deploy': return `kubectl -n ${ns} rollout undo ${deployment}`;
    case 'raise_memory_limit': return `kubectl -n ${ns} set resources ${deployment} --limits=memory=1Gi`;
    case 'raise_fd_limit': return `kubectl -n ${ns} set env ${deployment} NOFILE=65535`;
    default: return null;
  }
}

/** Describe how an action would run under a given adapter. Never executes. */
export function planAction(adapter: ActionAdapterId, action: string, incident: Incident): ActionPlan {
  const def = ACTION_BY_ID.get(action);
  if (adapter === 'dryRunKubectl') {
    const command = kubectlCommand(action, incident);
    return {
      adapter,
      action,
      command,
      simulated: true,
      note: command
        ? 'Dry run only: this command is printed for an operator to review, never executed.'
        : 'No kubectl mapping for this action; nothing would be dispatched (dry run only).',
    };
  }
  return {
    adapter,
    action,
    command: null,
    simulated: true,
    note: `Simulated: ${def?.label ?? action} is modelled, never executed against real infrastructure.`,
  };
}

export function listActionAdapters(): { id: ActionAdapterId; simulated: boolean; description: string }[] {
  return [
    { id: 'simulated', simulated: true, description: 'Report what the decision means. Default.' },
    { id: 'dryRunKubectl', simulated: true, description: 'Print the equivalent kubectl command for review. Never executed.' },
  ];
}
