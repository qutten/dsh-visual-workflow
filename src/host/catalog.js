const CATALOG_TTL_MS = 15_000
let catalogCache = null

function messageOf(error) {
  return error instanceof Error ? error.message : String(error)
}

export function resetCatalogCacheForTests() {
  catalogCache = null
}

async function mapLimit(items, limit, mapper) {
  const results = new Array(items.length)
  let cursor = 0
  async function worker() {
    while (true) {
      const index = cursor
      cursor += 1
      if (index >= items.length) return
      results[index] = await mapper(items[index], index)
    }
  }
  const workers = Array.from({ length: Math.min(limit, items.length) }, () => worker())
  await Promise.all(workers)
  return results
}

/**
 * Read the currently available DSH model catalog, including each model's
 * advertised reasoning efforts. Results are cached briefly because the canvas
 * asks for the catalog whenever a project is opened.
 */
export async function buildModelCatalog(ctx) {
  const now = Date.now()
  if (catalogCache && now - catalogCache.at < CATALOG_TTL_MS) {
    return catalogCache.value
  }

  const errors = []
  const warnings = []
  const llm = ctx.get('llm')
  if (!llm) {
    return { providers: [], errors: ['当前环境没有可用的 LLM 服务'], warnings }
  }

  let rawProviders = []
  try {
    rawProviders = llm.listProviders()
  } catch (error) {
    errors.push(`读取模型供应商失败：${messageOf(error)}`)
  }

  const providers = []
  for (const provider of rawProviders) {
    let models = []
    try {
      models = await llm.listModels(provider.id)
    } catch (error) {
      errors.push(`读取 ${provider.name ?? provider.id} 的模型列表失败：${messageOf(error)}`)
      continue
    }
    const detailed = await mapLimit(models, 4, async (model) => {
      let reasoningEfforts = []
      let defaultEffort = null
      try {
        const info = await llm.resolveModelInfo(provider.id, model.id)
        reasoningEfforts = (info?.reasoning?.efforts ?? []).map(effort => ({
          id: effort.id,
          name: effort.name ?? effort.id,
          description: effort.description ?? '',
        }))
        defaultEffort = info?.reasoning?.defaultEffort ?? null
      } catch (error) {
        warnings.push(`${provider.id}/${model.id} 的思考等级信息不可用：${messageOf(error)}`)
      }
      return {
        id: model.id,
        name: model.name ?? model.id,
        description: model.description ?? '',
        reasoningEfforts,
        defaultEffort,
      }
    })
    providers.push({
      id: provider.id,
      name: provider.name ?? provider.id,
      models: detailed,
    })
  }

  const value = { providers, errors, warnings }
  catalogCache = { at: now, value }
  return value
}

function normalizeSelection(selection, providers) {
  if (!selection || typeof selection !== 'object') return null
  const provider = providers.find(item => item.id === selection.provider)
  const model = provider?.models.find(item => item.id === selection.model)
  if (!provider || !model) return null
  let reasoningEffort = typeof selection.reasoningEffort === 'string' && selection.reasoningEffort
    ? selection.reasoningEffort
    : null
  if (reasoningEffort && !model.reasoningEfforts.some(effort => effort.id === reasoningEffort)) {
    reasoningEffort = null
  }
  return { provider: provider.id, model: model.id, reasoningEffort }
}

export function sessionProject(ctx, agent) {
  const service = ctx.get?.('workingDirectory') ?? ctx.workingDirectory
  return service?.get?.(agent.session) ?? agent.session?.header?.cwd
}

/**
 * New nodes inherit the newest live main Agent in this project when one exists,
 * otherwise DSH's configured default model selection.
 */
export function defaultSelectionForProject(ctx, project, catalog) {
  const providers = catalog?.providers ?? []
  if (providers.length === 0) return null

  let selection = null
  try {
    const agents = ctx.get('agents')?.list?.() ?? []
    const candidates = agents
      .filter(agent => agent?.session?.header && agent.session.header.origin !== 'subagent')
      .filter(agent => !project || sessionProject(ctx, agent) === project)
      .sort((left, right) => (right.session.header.createdAt ?? 0) - (left.session.header.createdAt ?? 0))
    if (candidates.length > 0) selection = candidates[0].model?.current?.() ?? null
  } catch {
    selection = null
  }
  if (!selection) {
    try {
      selection = ctx.get('agentDefaultModel')?.currentSelection?.() ?? null
    } catch {
      selection = null
    }
  }

  const normalized = normalizeSelection(selection, providers)
  if (normalized) return normalized

  for (const provider of providers) {
    if (provider.models.length > 0) {
      return { provider: provider.id, model: provider.models[0].id, reasoningEffort: null }
    }
  }
  return null
}

export async function modelCatalogResponse(ctx, project) {
  const catalog = await buildModelCatalog(ctx)
  return {
    ...catalog,
    defaultSelection: defaultSelectionForProject(ctx, project, catalog),
  }
}
