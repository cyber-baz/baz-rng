export const FIRST_STEPS_QUEST_ID = 'first-steps';
export const FIRST_STEPS_TARGETS = { rolls: 5, clovers: 3 } as const;

export type FirstStepsProgress = {
    rolls: number;
    clovers: number;
    claimed: boolean;
};

export function createInitialQuestProgress(): FirstStepsProgress {
    return { rolls: 0, clovers: 0, claimed: false };
}

export function normalizeQuestProgress(value: unknown): FirstStepsProgress {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        return createInitialQuestProgress();
    }
    const input = value as Record<string, unknown>;
    const count = (raw: unknown, cap: number) => Number.isFinite(raw)
        ? Math.max(0, Math.min(cap, Math.floor(raw as number)))
        : 0;
    const rolls = count(input.rolls, FIRST_STEPS_TARGETS.rolls);
    const clovers = count(input.clovers, FIRST_STEPS_TARGETS.clovers);
    return {
        rolls,
        clovers,
        claimed: input.claimed === true && rolls >= FIRST_STEPS_TARGETS.rolls && clovers >= FIRST_STEPS_TARGETS.clovers
    };
}

export function advanceQuestProgress(progress: FirstStepsProgress, objective: 'rolls' | 'clovers'): boolean {
    if (progress.claimed) return false;
    const target = FIRST_STEPS_TARGETS[objective];
    if (progress[objective] >= target) return false;
    progress[objective] += 1;
    return true;
}

export function isFirstStepsComplete(progress: FirstStepsProgress): boolean {
    return progress.rolls >= FIRST_STEPS_TARGETS.rolls && progress.clovers >= FIRST_STEPS_TARGETS.clovers;
}
