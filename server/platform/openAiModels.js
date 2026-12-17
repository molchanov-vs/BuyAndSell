export function teacherModel() {
  return process.env.OPENAI_MODEL_STANDARD?.trim() || process.env.OPENAI_MODEL?.trim() || 'gpt-6.1-terra';
}

export function fastModel() {
  return process.env.OPENAI_MODEL_FAST?.trim() || process.env.OPENAI_MODEL?.trim() || 'gpt-6-luna';
}

export const surveyModel = fastModel;

// Keep the short output budgets for the answer itself. Other model overrides
// may not support this parameter.
export function responseSettings(model) {
  if (/^(gpt-6-luna|gpt-6\.1-terra)(?:-\d{4}-\d{2}-\d{2})?$/.test(model)) {
    return { model, reasoning: { effort: 'none' } };
  }
  return { model };
}
