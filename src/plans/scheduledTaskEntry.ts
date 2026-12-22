/**
 * Headless entry for ScheduledTaskService (registered in index.js). Runs with
 * or without the app on screen; uses the saved settings and the model only
 * if one is already loaded, otherwise Basic mode.
 */
import { runAgentTurn } from '../agent/AgentOrchestrator';
import { sendNote } from '../day/note';
import { noteKind } from '../day/noteKind';
import { PlansNativeApi } from '../native/NativeBridges';
import { PlansStore } from './PlansStore';
import { runScheduledTask, type TaskRunData } from './ScheduledTasks';

const SAFE_POLICIES = [
  { name: 'send_sms', label: 'Sending messages', category: 'Messaging', requireApproval: true },
  { name: 'reply_to_notification', label: 'Replying to notifications', category: 'Messaging', requireApproval: true },
  { name: 'make_call', label: 'Placing phone calls', category: 'Phone', requireApproval: true },
  { name: 'perform_ui_action', label: 'Tapping inside other apps', category: 'Automation', requireApproval: true },
];

export const DEFAULT_AGENT_CTX = {
  preferences: {
    displayName: '',
    customInstructions: '',
    responseStyle: 'natural' as const,
    memoryEnabled: true,
    memories: [],
    activeRoutineId: 'assistant',
    routines: [],
  },
  runtimeConfig: {
    contextLength: 4096 as const,
    threads: 4 as const,
    temperature: 0.2,
    gpuOffload: false,
  },
  toolPolicies: SAFE_POLICIES,
};

export async function scheduledTaskHeadless(data: TaskRunData): Promise<void> {
  try {
    // The morning and evening notes need no model and no chat.
    const note = noteKind(data.prompt);
    if (note) {
      await sendNote(note);
      return;
    }
    await runScheduledTask(data, {
      runAgentTurn: (prompt, history, ctx, token, callbacks) =>
        runAgentTurn(prompt, history, ctx, token, callbacks),
      postResult: (id, title, body, sessionId) =>
        PlansNativeApi.postTaskResult(id, title, body, sessionId),
      defaults: DEFAULT_AGENT_CTX,
    });
  } finally {
    // The task may have rolled forward or finished: keep Plans in step.
    await PlansStore.refresh().catch(() => undefined);
  }
}
