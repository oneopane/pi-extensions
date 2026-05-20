import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { ImprovementKitApi } from "./api";
import { IMPROVEMENT_KIT_SINGLETON_KEY } from "./constants";
import { DomainRegistry } from "./domains/registry";
import { linkEvidence } from "./evidence/evidenceRefs";
import { searchSessionsWithStore, sessionExcerpt } from "./evidence/sessionSearch";
import { FeedbackService } from "./feedback/service";
import { collectSchemaInput, jsonSkeletonFromSchema, runWizard, schemaFormUsesFallback, validateSchemaValue } from "../forms";
import { ImprovementsService } from "./proposals/service";
import { getImprovementKitStore, type ImprovementKitStore } from "../storage/store";

export interface RuntimeOptions {
  storeDir?: string;
  sessionAllowedRoots?: string[];
}

export interface ImprovementKitRuntime {
  api: ImprovementKitApi;
  store: ImprovementKitStore;
  domains: DomainRegistry;
  extensionInstalled?: boolean;
}

export function createImprovementKitRuntime(_pi: ExtensionAPI, options: RuntimeOptions = {}): ImprovementKitRuntime {
  const store = getImprovementKitStore(options.storeDir);
  const domains = new DomainRegistry(store);
  domains.ensureGeneralDomain();
  const improvements = new ImprovementsService(store);
  const feedback = new FeedbackService(store, domains, { upsertCandidate: input => improvements.upsertCandidate(input) });

  const withSessionAllowedRoots = <T extends { allowedRoots?: string[] }>(params: T): T => ({ ...params, allowedRoots: [...(options.sessionAllowedRoots ?? []), ...(params.allowedRoots ?? [])] });

  const api: ImprovementKitApi = {
    domains: {
      register: registration => domains.registerSync(registration),
      list: () => domains.list(),
      get: id => domains.get(id)
    },
    feedback: {
      registerDomain: registration => domains.registerSync(registration),
      listDomains: () => domains.list(),
      getDomain: id => domains.get(id),
      record: input => feedback.record(input),
      list: filter => feedback.list(filter),
      get: id => feedback.get(id),
      update: (id, patch) => feedback.update(id, patch),
      resolve: (id, options) => feedback.resolve(id, options)
    },
    evidence: {
      searchSessions: params => searchSessionsWithStore(store, withSessionAllowedRoots(params as any)),
      excerptSession: params => sessionExcerpt(withSessionAllowedRoots(params as any)),
      linkEvidence: input => linkEvidence(store, input as any)
    },
    improvements: {
      upsertCandidate: input => improvements.upsertCandidate(input),
      listCandidates: filter => improvements.listCandidates(filter),
      createProposal: (candidateId, options) => improvements.createProposal(candidateId, options),
      listProposals: filter => improvements.listProposals(filter),
      transitionProposal: (proposalId, action, options) => improvements.transitionProposal(proposalId, action, options),
      supersedeProposal: (oldProposalId, newProposalId, note) => improvements.supersedeProposal(oldProposalId, newProposalId, note),
      registerActionRunner: runner => improvements.registerActionRunner(runner),
      listActionRunners: filter => improvements.listActionRunners(filter),
      onProposalApproved: callback => improvements.onProposalApproved(callback)
    },
    forms: {
      skeleton: schema => jsonSkeletonFromSchema(schema),
      usesJsonFallback: schema => schemaFormUsesFallback(schema),
      validate: (schema, value) => validateSchemaValue(schema, value),
      collect: (ctx, options) => collectSchemaInput(ctx, options as any) as any,
      wizard: (ctx, options) => runWizard(ctx, options as any) as any
    }
  };

  (api as any).__store = store;
  return { api, store, domains };
}

export function getImprovementKitRuntime(pi: ExtensionAPI, options: RuntimeOptions = {}): ImprovementKitRuntime {
  const host = pi as unknown as Record<symbol, ImprovementKitRuntime>;
  let runtime = host[IMPROVEMENT_KIT_SINGLETON_KEY];
  if (!runtime) {
    runtime = createImprovementKitRuntime(pi, options);
    host[IMPROVEMENT_KIT_SINGLETON_KEY] = runtime;
  }
  return runtime;
}

export function getImprovementKit(pi: ExtensionAPI, options?: RuntimeOptions): ImprovementKitApi {
  return getImprovementKitRuntime(pi, options).api;
}
