import { useCallback, useEffect, useRef, useState } from 'react';
import {
  claimUsername,
  createRecoveryLink,
  deleteAccount,
  fetchMe,
  fetchMyPlans,
  fetchPlan,
  redeemRecovery,
  removePlan,
  setShare,
  signOutDevice,
} from './api/backend';
import { ApiError, describeError } from './api/http';
import {
  clearAllLocalData,
  deleteDemoPlan,
  forgetCheckedIds,
  loadDemoPlans,
  loadProvisionalIdentity,
  resetProvisionalIdentity,
  saveCheckedIds,
  saveDemoPlan,
  updateDemoPlan,
} from './api/storageClient';
import { AccountSheet } from './components/AccountSheet';
import { AgentLounge } from './components/AgentLounge';
import { AmbientCanvas } from './components/AmbientCanvas';
import { DemoScenariosSection } from './components/DemoScenariosSection';
import { Header } from './components/Header';
import { HeroSection } from './components/HeroSection';
import { PlanDashboard } from './components/PlanDashboard';
import { ThemeGallery } from './components/ThemeGallery';
import { WarRoom, type NodePhase, type WarRoomState } from './components/WarRoom';
import { YourPlansSection } from './components/YourPlansSection';
import {
  DEMO_SCENARIOS,
  getThemeConfig,
  type DemoScenario,
  type ThemeConfig,
} from './config/themes';
import { runLivePlan } from './engine/liveRun';
import { simulateAgentPlanRun, type SimulatedRunBundle } from './engine/planSimulator';
import { useLenisScroll } from './hooks/useLenisScroll';
import { addDays, todayInIst } from './shared/time';
import type {
  PlanRequest,
  PlanRevisionLineage,
  SavedPlan,
  SelectableThemeId,
  ThemeId,
  UserIdentity,
} from './shared/types';

const PLAN_ROUTE = /^\/plan\/([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\/?$/;

function createEmptyWarRoomState(): WarRoomState {
  return {
    isStreaming: false,
    currentRound: 1,
    activeAgent: null,
    statusLabel: 'Standing by…',
    events: [],
    taskGraph: [],
    nodeStatuses: {
      budget_split: 'queued',
      schedule: 'queued',
      checklist: 'queued',
    },
    liveBudget: null,
    liveSchedule: null,
    liveChecklist: null,
    flashedPanels: {},
  };
}

function mergePlans(serverPlans: SavedPlan[], demoPlans: SavedPlan[]): SavedPlan[] {
  return [...serverPlans, ...demoPlans].sort((a, b) =>
    a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0,
  );
}

/** Replaces the page's robots meta so shared and recovery pages are never indexed. */
function markNoIndex(): void {
  const meta = document.createElement('meta');
  meta.name = 'robots';
  meta.content = 'noindex, nofollow';
  document.head.appendChild(meta);
}

export default function App() {
  const { scrollProgress, scrollToTarget, scrollToTop } = useLenisScroll();

  const [activeTheme, setActiveTheme] = useState<ThemeId>('welcome');
  const [selectedThemeId, setSelectedThemeId] =
    useState<SelectableThemeId | null>(null);
  const [briefPreset, setBriefPreset] = useState<
    Partial<PlanRequest> | undefined
  >(undefined);

  // The server creates the real user on the first live run; until then a provisional handle shows.
  const [user, setUser] = useState<UserIdentity>(() => loadProvisionalIdentity());
  const [hasServerUser, setHasServerUser] = useState(false);
  const [savedPlans, setSavedPlans] = useState<SavedPlan[]>(() =>
    loadDemoPlans(),
  );
  const serverPlansRef = useRef<SavedPlan[]>([]);
  const [activePlan, setActivePlan] = useState<SavedPlan | null>(null);
  const [viewOnly, setViewOnly] = useState(false);

  const [showWarRoom, setShowWarRoom] = useState(false);
  const [warRoomState, setWarRoomState] = useState<WarRoomState>(
    createEmptyWarRoomState,
  );
  const [fastMode, setFastMode] = useState(false);
  const fastModeRef = useRef(false);
  fastModeRef.current = fastMode;

  const [accountOpen, setAccountOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const runTokenRef = useRef(0);
  const activeBundleRef = useRef<SimulatedRunBundle | null>(null);
  const liveAbortRef = useRef<AbortController | null>(null);

  // Apply data-theme attribute smoothly to <html>
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', activeTheme);
  }, [activeTheme]);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(null), 7000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  // Abort any in-flight live run when the page goes away.
  useEffect(() => () => liveAbortRef.current?.abort(), []);

  const refreshPlans = useCallback(async (plannedBy: string) => {
    try {
      serverPlansRef.current = await fetchMyPlans(plannedBy);
    } catch {
      // Keep whatever we had; the list is a convenience, not critical.
    }
    setSavedPlans(mergePlans(serverPlansRef.current, loadDemoPlans()));
  }, []);

  const adoptServerUser = useCallback(
    async (serverUser: UserIdentity) => {
      setUser(serverUser);
      setHasServerUser(true);
      await refreshPlans(serverUser.username);
    },
    [refreshPlans],
  );

  // Bootstrap: recovery link, shared plan link, or the returning visitor's identity and plans.
  useEffect(() => {
    let cancelled = false;
    const { pathname, hash } = window.location;

    const bootstrap = async () => {
      if (pathname === '/recover') {
        markNoIndex();
        const code = hash.replace(/^#/, '');
        // Remove the secret from the address bar and history before doing anything else.
        window.history.replaceState(null, '', '/');
        if (code) {
          try {
            const restored = await redeemRecovery(code);
            if (cancelled) return;
            await adoptServerUser(restored);
            setNotice(
              `Session restored for @${restored.username}. Recovery link has been retired.`,
            );
            return;
          } catch (err) {
            if (!cancelled) setNotice(describeError(err));
          }
        } else {
          setNotice('This recovery link is incomplete.');
        }
      }

      try {
        const me = await fetchMe();
        if (cancelled) return;
        if (me) await adoptServerUser(me);
      } catch {
        // Offline or API down: the demo scenarios still work with the provisional handle.
      }

      const shared = PLAN_ROUTE.exec(pathname);
      if (shared?.[1]) {
        markNoIndex();
        try {
          const { plan, isOwner } = await fetchPlan(shared[1]);
          if (cancelled) return;
          setActiveTheme(plan.request.themeId);
          setSelectedThemeId(plan.request.themeId);
          setBriefPreset(plan.request);
          setViewOnly(!isOwner);
          setActivePlan(plan);
          window.setTimeout(() => scrollToTarget('#final-dashboard'), 400);
        } catch (err) {
          if (cancelled) return;
          setNotice(
            err instanceof ApiError && err.status === 404
              ? 'This plan is private or no longer exists.'
              : describeError(err),
          );
        }
      }
    };

    void bootstrap();
    return () => {
      cancelled = true;
    };
    // Runs once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const finalizeBundleImmediately = useCallback(
    (bundle: SimulatedRunBundle, shouldScroll: boolean) => {
      runTokenRef.current += 1;
      activeBundleRef.current = null;

      setWarRoomState({
        isStreaming: false,
        currentRound: bundle.savedPlan.stats.roundsUsed,
        activeAgent: null,
        statusLabel:
          bundle.savedPlan.riskLevel === 'LOW'
            ? 'Audit complete — plan verified'
            : 'Audit complete — finalized with advisories',
        events: bundle.events,
        taskGraph: bundle.taskGraph,
        nodeStatuses: {
          budget_split: 'verified',
          schedule: 'verified',
          checklist: 'verified',
        },
        liveBudget: bundle.finalPlan.budget,
        liveSchedule: bundle.finalPlan.schedule,
        liveChecklist: bundle.finalPlan.checklist,
        flashedPanels: {
          budget_split: true,
          schedule: true,
          checklist: true,
        },
      });

      // Demo replays are recorded fixtures: they stay on this device and never reach the server.
      saveDemoPlan(bundle.savedPlan);
      setSavedPlans(mergePlans(serverPlansRef.current, loadDemoPlans()));
      setActivePlan(bundle.savedPlan);
      setViewOnly(false);

      if (shouldScroll) {
        window.setTimeout(() => scrollToTarget('#final-dashboard'), 180);
      }
    },
    [scrollToTarget],
  );

  /** Real run: streams from the backend, which calls Gemini and saves the finished plan. */
  const runLivePipeline = useCallback(
    async (
      request: PlanRequest,
      replan?: {
        parentPlanId: string;
        overrides: Partial<
          Pick<PlanRequest, 'budgetInr' | 'guestCount' | 'eventDate' | 'notes'>
        >;
        lineage: PlanRevisionLineage;
      },
    ) => {
      const myToken = ++runTokenRef.current;
      activeBundleRef.current = null;
      liveAbortRef.current?.abort();
      const controller = new AbortController();
      liveAbortRef.current = controller;

      setActiveTheme(request.themeId);
      setSelectedThemeId(request.themeId);
      setShowWarRoom(true);
      setActivePlan(null);
      setViewOnly(false);
      setWarRoomState({
        ...createEmptyWarRoomState(),
        isStreaming: true,
        isLive: true,
        activeAgent: 'mastermind',
        statusLabel: 'Mastermind architecting dependency task graph…',
      });
      window.setTimeout(() => scrollToTarget('#war-room'), 100);

      try {
        const saved = await runLivePlan({
          request,
          ...(replan ? { replan } : {}),
          username: user.username,
          signal: controller.signal,
          onState: (updater) => {
            if (runTokenRef.current === myToken) {
              setWarRoomState((prev) => ({ ...updater(prev), isLive: true }));
            }
          },
        });
        if (runTokenRef.current !== myToken) return;

        // The server may have just created this visitor's identity.
        let plannedBy = user.username;
        try {
          const me = await fetchMe();
          if (me) {
            plannedBy = me.username;
            await adoptServerUser(me);
          }
        } catch {
          // Plan is saved either way; identity refresh can happen on the next load.
        }
        if (runTokenRef.current !== myToken) return;
        setActivePlan({ ...saved, plannedBy });
        window.setTimeout(() => scrollToTarget('#final-dashboard'), 180);
      } catch (err) {
        if (controller.signal.aborted || runTokenRef.current !== myToken) return;
        const message = describeError(err);
        console.error('Live run failed', err);
        setWarRoomState((prev) => ({
          ...prev,
          isStreaming: false,
          activeAgent: null,
          statusLabel: `The live run stopped: ${message} Your inputs are kept, so you can retry.`,
        }));
        setNotice(message);
      }
    },
    [user.username, scrollToTarget, adoptServerUser],
  );

  const runMultiAgentPipeline = useCallback(
    async (
      request: PlanRequest,
      options?: {
        mode?: 'live' | 'demo_replay';
        lineage?: PlanRevisionLineage;
        instant?: boolean;
      },
    ) => {
      if (options?.mode === 'live') {
        await runLivePipeline(request);
        return;
      }

      liveAbortRef.current?.abort();
      const myToken = ++runTokenRef.current;
      const bundle = simulateAgentPlanRun(request, user.username, {
        mode: 'demo_replay',
        lineage: options?.lineage,
      });
      activeBundleRef.current = bundle;

      setActiveTheme(request.themeId);
      setSelectedThemeId(request.themeId);
      setShowWarRoom(true);
      setActivePlan(null);

      if (options?.instant) {
        finalizeBundleImmediately(bundle, true);
        return;
      }

      setWarRoomState({
        isStreaming: true,
        currentRound: 1,
        activeAgent: 'mastermind',
        statusLabel: 'Mastermind architecting dependency task graph…',
        events: [],
        taskGraph: [],
        nodeStatuses: {
          budget_split: 'queued',
          schedule: 'queued',
          checklist: 'queued',
        },
        liveBudget: null,
        liveSchedule: null,
        liveChecklist: null,
        flashedPanels: {},
      });

      window.setTimeout(() => scrollToTarget('#war-room'), 100);

      const wait = (baseMs: number) =>
        new Promise<void>((resolve) => {
          const factor = fastModeRef.current ? 0.42 : 1;
          window.setTimeout(resolve, Math.round(baseMs * factor));
        });

      const steps: Array<{ delayMs: number; apply: () => void }> = [
        {
          delayMs: 650,
          apply: () =>
            setWarRoomState((prev) => ({
              ...prev,
              activeAgent: 'mastermind',
              statusLabel: 'Mastermind finalized 2-wave task graph',
              taskGraph: bundle.taskGraph,
              events: bundle.events.slice(0, 2),
            })),
        },
        {
          delayMs: 650,
          apply: () =>
            setWarRoomState((prev) => ({
              ...prev,
              activeAgent: 'workhorse',
              statusLabel:
                'Workhorse running Wave 1 (Budget + Run Sheet) in parallel…',
              nodeStatuses: {
                budget_split: 'running',
                schedule: 'running',
                checklist: 'queued',
              },
              events: bundle.events.slice(0, 3),
            })),
        },
        {
          delayMs: 800,
          apply: () =>
            setWarRoomState((prev) => ({
              ...prev,
              activeAgent: 'workhorse',
              statusLabel: 'Wave 1 complete — launching Wave 2 Checklist…',
              liveBudget: bundle.draftPlan.budget,
              liveSchedule: bundle.draftPlan.schedule,
              nodeStatuses: {
                budget_split: 'running',
                schedule: 'running',
                checklist: 'running',
              },
              events: bundle.events.slice(0, 5),
            })),
        },
        {
          delayMs: 650,
          apply: () =>
            setWarRoomState((prev) => ({
              ...prev,
              activeAgent: 'validator',
              statusLabel:
                'Layer 1: Deterministic Code Check auditing math & overlaps…',
              liveChecklist: bundle.draftPlan.checklist,
              events: bundle.events.slice(0, 6),
            })),
        },
        {
          delayMs: 750,
          apply: () => {
            const flaggedNodes: Record<'budget_split' | 'schedule' | 'checklist', NodePhase> = {
              budget_split: bundle.layer1DraftIssues.some(
                (i) => i.taskId === 'budget_split',
              )
                ? 'flagged'
                : 'verified',
              schedule: bundle.layer1DraftIssues.some(
                (i) => i.taskId === 'schedule',
              )
                ? 'flagged'
                : 'verified',
              checklist: bundle.layer1DraftIssues.some(
                (i) => i.taskId === 'checklist',
              )
                ? 'flagged'
                : 'verified',
            };
            setWarRoomState((prev) => ({
              ...prev,
              activeAgent: 'devils_advocate',
              statusLabel:
                "Layer 2: Devil's Advocate auditing domain & safety blind spots…",
              nodeStatuses: flaggedNodes,
              events: bundle.events.slice(0, 7),
            }));
          },
        },
        {
          delayMs: 850,
          apply: () =>
            setWarRoomState((prev) => ({
              ...prev,
              activeAgent: 'devils_advocate',
              statusLabel:
                "Devil's Advocate returned FAIL — routing failing tasks back to Workhorse",
              nodeStatuses: {
                budget_split: 'flagged',
                schedule: 'flagged',
                checklist: 'flagged',
              },
              events: bundle.events.slice(0, 8),
            })),
        },
        {
          delayMs: 700,
          apply: () =>
            setWarRoomState((prev) => ({
              ...prev,
              currentRound: 2,
              activeAgent: 'workhorse',
              statusLabel:
                'Round 2: Workhorse executing targeted fixes & dependent updates…',
              nodeStatuses: {
                budget_split: 'revising',
                schedule: 'revising',
                checklist: 'revising',
              },
              events: bundle.events.slice(0, 9),
            })),
        },
        {
          delayMs: 900,
          apply: () =>
            setWarRoomState((prev) => ({
              ...prev,
              activeAgent: 'validator',
              statusLabel: 'Running Final Validation Pass on patched plan…',
              liveBudget: bundle.finalPlan.budget,
              liveSchedule: bundle.finalPlan.schedule,
              liveChecklist: bundle.finalPlan.checklist,
              flashedPanels: {
                budget_split: true,
                schedule: true,
                checklist: true,
              },
              nodeStatuses: {
                budget_split: 'verified',
                schedule: 'verified',
                checklist: 'verified',
              },
              events: bundle.events.slice(0, 10),
            })),
        },
        {
          delayMs: 650,
          apply: () => {
            finalizeBundleImmediately(bundle, true);
          },
        },
      ];

      for (const step of steps) {
        await wait(step.delayMs);
        if (runTokenRef.current !== myToken) return;
        step.apply();
      }
    },
    [user.username, scrollToTarget, finalizeBundleImmediately, runLivePipeline],
  );

  // Support ?autostart=1 for rapid testing & direct inspection
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      const scenario = DEMO_SCENARIOS[0];
      const req: PlanRequest = {
        themeId: scenario.themeId,
        eventType: scenario.eventType,
        eventDate: addDays(todayInIst(), scenario.daysOut),
        budgetInr: scenario.budgetInr,
        guestCount: scenario.guestCount,
        notes: scenario.notes,
      };
      setBriefPreset(req);
      void runMultiAgentPipeline(req, { mode: 'demo_replay', instant: true });
    }
    // Run only once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSelectTheme = (theme: ThemeConfig) => {
    setActiveTheme(theme.id);
    setSelectedThemeId(theme.id);
    setBriefPreset(undefined);
    window.setTimeout(() => scrollToTarget('#agent-lounge'), 90);
  };

  const handleLaunchScenario = (scenario: DemoScenario) => {
    const req: PlanRequest = {
      themeId: scenario.themeId,
      eventType: scenario.eventType,
      eventDate: addDays(todayInIst(), scenario.daysOut),
      budgetInr: scenario.budgetInr,
      guestCount: scenario.guestCount,
      notes: scenario.notes,
    };
    setBriefPreset(req);
    void runMultiAgentPipeline(req, { mode: 'demo_replay' });
  };

  const handleOpenSavedPlan = async (plan: SavedPlan) => {
    runTokenRef.current += 1;
    liveAbortRef.current?.abort();
    setActiveTheme(plan.request.themeId);
    setSelectedThemeId(plan.request.themeId);
    setBriefPreset(plan.request);
    setShowWarRoom(false);
    setViewOnly(false);

    let full = plan;
    if (plan.summaryOnly) {
      try {
        full = (await fetchPlan(plan.id)).plan;
      } catch (err) {
        setNotice(describeError(err));
        return;
      }
    }
    setActivePlan(full);
    window.setTimeout(() => scrollToTarget('#final-dashboard'), 90);
  };

  const patchPlanEverywhere = (
    planId: string,
    patch: (p: SavedPlan) => SavedPlan,
  ) => {
    serverPlansRef.current = serverPlansRef.current.map((p) =>
      p.id === planId ? patch(p) : p,
    );
    setSavedPlans((list) => list.map((p) => (p.id === planId ? patch(p) : p)));
    setActivePlan((curr) => (curr && curr.id === planId ? patch(curr) : curr));
  };

  const handleToggleShare = async (planId: string) => {
    const target =
      activePlan?.id === planId
        ? activePlan
        : savedPlans.find((p) => p.id === planId);
    if (!target) return;
    if (target.mode === 'demo_replay') {
      setNotice(
        'Demo replays live only on this device and have no shareable link. Run a live plan to share it.',
      );
      return;
    }
    try {
      const enabled = await setShare(planId, !target.shareEnabled);
      patchPlanEverywhere(planId, (p) => ({ ...p, shareEnabled: enabled }));
    } catch (err) {
      setNotice(describeError(err));
    }
  };

  const handleToggleChecklistItem = (planId: string, itemId: string) => {
    const current = activePlan?.id === planId ? activePlan : null;
    const ids = current?.checkedChecklistIds ?? [];
    const next = ids.includes(itemId)
      ? ids.filter((id) => id !== itemId)
      : [...ids, itemId];
    if (current?.mode === 'demo_replay') {
      updateDemoPlan(planId, (p) => ({ ...p, checkedChecklistIds: next }));
    } else {
      saveCheckedIds(planId, next);
    }
    patchPlanEverywhere(planId, (p) => ({ ...p, checkedChecklistIds: next }));
  };

  const handleDeletePlan = async (planId: string) => {
    const target =
      activePlan?.id === planId
        ? activePlan
        : savedPlans.find((p) => p.id === planId);
    try {
      if (target?.mode === 'demo_replay') {
        deleteDemoPlan(planId);
      } else {
        await removePlan(planId);
        serverPlansRef.current = serverPlansRef.current.filter((p) => p.id !== planId);
      }
    } catch (err) {
      setNotice(describeError(err));
      return;
    }
    forgetCheckedIds(planId);
    setSavedPlans(mergePlans(serverPlansRef.current, loadDemoPlans()));
    setActivePlan((curr) => (curr && curr.id === planId ? null : curr));
  };

  const handleReplan = (
    parentPlan: SavedPlan,
    nextRequest: PlanRequest,
    deltaSummary: string,
  ) => {
    setBriefPreset(nextRequest);
    const lineage: PlanRevisionLineage = {
      parentPlanId: parentPlan.id,
      parentEventType: parentPlan.request.eventType,
      deltaSummary,
      createdAt: new Date().toISOString(),
    };

    if (parentPlan.mode === 'demo_replay') {
      void runMultiAgentPipeline(nextRequest, { mode: 'demo_replay', lineage });
      return;
    }

    const before = parentPlan.request;
    const overrides: Partial<
      Pick<PlanRequest, 'budgetInr' | 'guestCount' | 'eventDate' | 'notes'>
    > = {};
    if (nextRequest.budgetInr !== before.budgetInr) overrides.budgetInr = nextRequest.budgetInr;
    if (nextRequest.guestCount !== before.guestCount) overrides.guestCount = nextRequest.guestCount;
    if (nextRequest.eventDate !== before.eventDate) overrides.eventDate = nextRequest.eventDate;
    if (nextRequest.notes !== before.notes) overrides.notes = nextRequest.notes;
    if (Object.keys(overrides).length === 0) {
      setNotice('Nothing changed from the original plan.');
      return;
    }
    void runLivePipeline(nextRequest, {
      parentPlanId: parentPlan.id,
      overrides,
      lineage,
    });
  };

  const handleSkipToFinal = () => {
    if (activeBundleRef.current) {
      finalizeBundleImmediately(activeBundleRef.current, true);
    }
  };

  const handleSaveUsername = async (
    raw: string,
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!hasServerUser) {
      return {
        ok: false,
        error:
          'Run your first live plan to activate your private handle, then you can customise it here.',
      };
    }
    try {
      const updated = await claimUsername(raw);
      setUser(updated);
      serverPlansRef.current = serverPlansRef.current.map((p) => ({
        ...p,
        plannedBy: updated.username,
      }));
      setSavedPlans(mergePlans(serverPlansRef.current, loadDemoPlans()));
      setActivePlan((curr) => (curr ? { ...curr, plannedBy: updated.username } : curr));
      return { ok: true };
    } catch (err) {
      if (err instanceof ApiError && err.code === 'USERNAME_TAKEN') {
        return { ok: false, error: 'That handle is already taken. Try another.' };
      }
      return { ok: false, error: describeError(err) };
    }
  };

  const handleGenerateRecovery = async (): Promise<string | null> => {
    if (!hasServerUser) {
      setNotice(
        'Run your first live plan to activate your identity, then you can save a recovery link.',
      );
      return null;
    }
    try {
      return await createRecoveryLink();
    } catch (err) {
      setNotice(describeError(err));
      return null;
    }
  };

  const resetToWelcome = () => {
    runTokenRef.current += 1;
    liveAbortRef.current?.abort();
    serverPlansRef.current = [];
    setSavedPlans(mergePlans([], loadDemoPlans()));
    setActivePlan(null);
    setShowWarRoom(false);
  };

  const handleForgetDevice = async () => {
    try {
      if (hasServerUser) await signOutDevice();
    } catch (err) {
      setNotice(describeError(err));
      return;
    }
    setHasServerUser(false);
    setUser(resetProvisionalIdentity());
    resetToWelcome();
  };

  const handleDeleteAllData = async () => {
    try {
      if (hasServerUser) await deleteAccount(user.username);
    } catch (err) {
      setNotice(describeError(err));
      return;
    }
    clearAllLocalData();
    setHasServerUser(false);
    setUser(loadProvisionalIdentity());
    resetToWelcome();
    setActiveTheme('welcome');
    setSelectedThemeId(null);
  };

  const activeThemeConfig = selectedThemeId
    ? getThemeConfig(selectedThemeId)
    : null;

  return (
    <div className="relative min-h-screen">
      <AmbientCanvas
        activeTheme={activeTheme}
        scrollProgress={scrollProgress}
      />

      <Header
        username={user.username}
        planCount={savedPlans.length}
        scrollProgress={scrollProgress}
        onGoHome={() => {
          setActiveTheme('welcome');
          scrollToTop();
        }}
        onNavigate={(selector) => scrollToTarget(selector)}
        onOpenAccount={() => setAccountOpen(true)}
      />

      {notice && (
        <div
          role="status"
          className="no-print border-b px-5 py-3 text-center text-xs font-semibold"
          style={{
            backgroundColor: 'var(--status-resolved-bg)',
            borderColor: 'var(--status-resolved-border)',
            color: 'var(--status-resolved-ink)',
          }}
        >
          {notice}
        </div>
      )}

      <main>
        {/* Stage 1: Welcome Hero + Interactive Clay Trio + Process Proof Strip */}
        <HeroSection
          username={user.username}
          hasSavedPlans={savedPlans.length > 0}
          onStartPlanning={() => scrollToTarget('#theme-picker')}
          onRunQuickDemo={() => handleLaunchScenario(DEMO_SCENARIOS[0])}
        />

        {/* Returning Visitor Shelf: Your Plans */}
        <YourPlansSection
          username={user.username}
          plans={savedPlans}
          activePlanId={activePlan?.id ?? null}
          onOpenPlan={(plan) => void handleOpenSavedPlan(plan)}
          onDeletePlan={(id) => void handleDeletePlan(id)}
          onStartNew={() => scrollToTarget('#theme-picker')}
        />

        {/* Stage 2: Theme Gallery (8 Selectable Daylight Editorial Palettes) */}
        <ThemeGallery
          selectedThemeId={selectedThemeId}
          onSelectTheme={handleSelectTheme}
        />

        {/* Official 3 PRD Demo Audit Scenarios */}
        <DemoScenariosSection onLaunchScenario={handleLaunchScenario} />

        {/* Stage 3: Agent Lounge (appears once a theme is selected) */}
        {activeThemeConfig && (
          <AgentLounge
            theme={activeThemeConfig}
            initialValues={briefPreset}
            isRunning={warRoomState.isStreaming}
            onSubmitPlan={(req) =>
              void runMultiAgentPipeline(req, { mode: 'live' })
            }
          />
        )}

        {/* Stage 4: Live Collaboration War Room */}
        {showWarRoom && (
          <WarRoom
            state={warRoomState}
            fastMode={fastMode}
            onToggleFastMode={() => setFastMode((v) => !v)}
            onSkipToFinal={handleSkipToFinal}
          />
        )}

        {/* Stage 5: Final Plan Deliverable Dashboard */}
        {activePlan && (
          <PlanDashboard
            plan={activePlan}
            viewOnly={viewOnly}
            onToggleShare={(id) => void handleToggleShare(id)}
            onToggleChecklistItem={handleToggleChecklistItem}
            onReplan={handleReplan}
            onDeletePlan={(id) => void handleDeletePlan(id)}
          />
        )}
      </main>

      <footer className="no-print border-t border-[var(--border)] py-10">
        <div className="mx-auto flex max-w-[1200px] flex-col items-center justify-between gap-4 px-5 text-xs text-[var(--muted)] sm:flex-row sm:px-8">
          <div className="flex items-center gap-3">
            <span className="font-display text-base font-semibold text-[var(--ink)]">
              Quorum
            </span>
            <span aria-hidden="true">·</span>
            <span>Three-Agent Verified Event Planner</span>
          </div>
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => scrollToTarget('#theme-picker')}
              className="cursor-pointer hover:text-[var(--ink)]"
            >
              Themes
            </button>
            <button
              type="button"
              onClick={() => scrollToTarget('#demo-scenarios')}
              className="cursor-pointer hover:text-[var(--ink)]"
            >
              Scenarios
            </button>
            <button
              type="button"
              onClick={() => setAccountOpen(true)}
              className="cursor-pointer hover:text-[var(--ink)]"
            >
              Privacy &amp; Identity
            </button>
          </div>
        </div>
      </footer>

      <AccountSheet
        open={accountOpen}
        user={user}
        planCount={savedPlans.length}
        onClose={() => setAccountOpen(false)}
        onSaveUsername={handleSaveUsername}
        onGenerateRecoveryLink={handleGenerateRecovery}
        onForgetDevice={handleForgetDevice}
        onDeleteAllData={handleDeleteAllData}
      />
    </div>
  );
}
