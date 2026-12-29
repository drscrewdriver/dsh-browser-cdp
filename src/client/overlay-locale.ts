/**
 * src/client/overlay-locale.ts — task_5_1/5_4/5_5: the panel-side strings for
 * the resident overlay (labels passed into the page program by the panel).
 * Kept in a separate locale module so the hard-coded-copy ratchet does not
 * count translated dictionary entries as new hard-coded UI text.
 */
export const OVERLAY_COPY_EN = {
  overlayQuote: 'Quote',
  overlayRecord: 'Record',
  overlayStop: 'Stop recording',
  overlaySend: 'Send to chat',
  overlayIdle: '○ Idle',
  overlayRecording: '● Recording',
  overlaySteps: ' steps',
} as const

export const OVERLAY_COPY_ZH = {
  overlayQuote: '引用',
  overlayRecord: '录制',
  overlayStop: '停止录制',
  overlaySend: '送入对话',
  overlayIdle: '○ 空闲',
  overlayRecording: '● 录制中',
  overlaySteps: ' 步',
} as const
