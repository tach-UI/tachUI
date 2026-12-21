import { describe, expect, it, vi, afterEach } from 'vitest'
import { HTML } from '@tachui/primitives'
import {
  _pushNavigationEnvironmentDismiss,
  _setNavigationEnvironmentContext,
  NavigationEnvironmentProvider,
  NavigationEnvironmentUtils,
  clearNavigationEnvironment,
  getNavigationEnvironment,
  useNavigationEnvironmentContext,
  useNavigationEnvironmentRouter,
  useNavigationEnvironmentState,
  withNavigationEnvironment,
} from '../src/navigation-environment'
import type { NavigationContext, NavigationRouter } from '../src/types'

function createContext(id: string): NavigationContext {
  return {
    navigationId: id,
    currentPath: `/${id}`,
    stack: [],
    canGoBack: false,
    canGoForward: false,
  } as NavigationContext
}

function createRouter(): NavigationRouter {
  return {} as NavigationRouter
}

function createProvider(
  context: NavigationContext,
  router: NavigationRouter,
  dismiss: () => void
) {
  return NavigationEnvironmentProvider({
    context,
    router,
    dismiss,
  } as any)
}

function unmount(component: ReturnType<typeof NavigationEnvironmentProvider>) {
  if (component.cleanup) {
    component.cleanup.forEach(cleanup => cleanup())
  } else {
    ;(component as any)._cleanup?.()
  }
}

describe('navigation environment frame ownership', () => {
  afterEach(() => {
    clearNavigationEnvironment()
  })

  it('restores the outer provider environment and dismiss after inner unmount', () => {
    const outerContext = createContext('outer')
    const innerContext = createContext('inner')
    const outerRouter = createRouter()
    const innerRouter = createRouter()
    const outerDismiss = vi.fn()
    const innerDismiss = vi.fn()
    const outer = createProvider(outerContext, outerRouter, outerDismiss)
    const inner = createProvider(innerContext, innerRouter, innerDismiss)

    expect(getNavigationEnvironment()).toEqual({
      context: innerContext,
      router: innerRouter,
      dismiss: innerDismiss,
    })

    unmount(inner)

    expect(getNavigationEnvironment()).toEqual({
      context: outerContext,
      router: outerRouter,
      dismiss: outerDismiss,
    })

    unmount(outer)
    expect(getNavigationEnvironment()).toBeNull()
  })

  it('keeps the inner environment when the outer provider unmounts first', () => {
    const outerContext = createContext('outer')
    const innerContext = createContext('inner')
    const innerRouter = createRouter()
    const outer = createProvider(outerContext, createRouter(), vi.fn())
    const inner = createProvider(innerContext, innerRouter, vi.fn())

    unmount(outer)

    expect(getNavigationEnvironment()).toEqual({
      context: innerContext,
      router: innerRouter,
      dismiss: expect.any(Function),
    })

    unmount(inner)
    expect(getNavigationEnvironment()).toBeNull()
  })

  it('registers component cleanup for a withNavigationEnvironment frame', () => {
    const context = createContext('component')
    const router = createRouter()
    const dismiss = vi.fn()
    const component = HTML.div({ children: 'content' }).build()
    const wrapped = withNavigationEnvironment(component, {
      context,
      router,
      dismiss,
    } as any)

    expect(getNavigationEnvironment()).toEqual({ context, router, dismiss })
    expect(wrapped.cleanup).toBeDefined()

    unmount(wrapped)

    expect(getNavigationEnvironment()).toBeNull()
  })

  it('keeps component and provider frames consistent in either cleanup order', () => {
    const componentContext = createContext('component')
    const componentRouter = createRouter()
    const component = HTML.div({ children: 'content' }).build()
    const wrapped = withNavigationEnvironment(component, {
      context: componentContext,
      router: componentRouter,
    } as any)
    const provider = createProvider(
      createContext('provider'),
      createRouter(),
      vi.fn()
    )

    unmount(provider)
    expect(getNavigationEnvironment()).toEqual({
      context: componentContext,
      router: componentRouter,
      dismiss: expect.any(Function),
    })

    unmount(wrapped)
    expect(getNavigationEnvironment()).toBeNull()
  })

  it('does not create a global environment mirror', () => {
    const provider = createProvider(
      createContext('provider'),
      createRouter(),
      vi.fn()
    )
    const component = HTML.div({ children: 'content' }).build()
    const wrapped = withNavigationEnvironment(component, {
      context: createContext('component'),
      router: createRouter(),
    })

    expect(Reflect.get(globalThis, '__navigationEnvironment')).toBeUndefined()

    unmount(wrapped)
    unmount(provider)
    expect(Reflect.get(globalThis, '__navigationEnvironment')).toBeUndefined()
  })

  it('clears inherited context and router when a context owner is removed', () => {
    const context = createContext('context')
    const dismiss = vi.fn()
    _setNavigationEnvironmentContext(context)
    const removeDismiss = _pushNavigationEnvironmentDismiss(dismiss)

    expect(getNavigationEnvironment()).toEqual({
      context,
      router: expect.any(Object),
      dismiss,
    })

    _setNavigationEnvironmentContext(null)

    expect(getNavigationEnvironment()).toEqual({
      context: null,
      router: null,
      dismiss,
    })

    removeDismiss()
    expect(getNavigationEnvironment()).toBeNull()
  })

  it('resolves an omitted dismiss from the nearest active owner', () => {
    const context = createContext('context')
    const previousDismiss = vi.fn()
    const currentDismiss = vi.fn()
    _setNavigationEnvironmentContext(context)
    const removePreviousDismiss =
      _pushNavigationEnvironmentDismiss(previousDismiss)
    const removeCurrentDismiss = _pushNavigationEnvironmentDismiss(currentDismiss)
    const provider = NavigationEnvironmentProvider({
      router: createRouter(),
    })

    expect(getNavigationEnvironment()?.dismiss).toBe(currentDismiss)

    removeCurrentDismiss()
    expect(getNavigationEnvironment()?.dismiss).toBe(previousDismiss)

    removePreviousDismiss()
    const environment = getNavigationEnvironment()
    expect(environment?.dismiss).not.toBe(previousDismiss)
    environment?.dismiss()
    expect(previousDismiss).not.toHaveBeenCalled()
    expect(currentDismiss).not.toHaveBeenCalled()

    unmount(provider)
    _setNavigationEnvironmentContext(null)
  })

  it('keeps out-of-order provider cleanup safe with omitted dismiss', () => {
    const outerContext = createContext('outer')
    const innerContext = createContext('inner')
    const innerRouter = createRouter()
    const outerDismiss = vi.fn()
    const outer = createProvider(outerContext, createRouter(), outerDismiss)
    const inner = NavigationEnvironmentProvider({
      context: innerContext,
      router: innerRouter,
    })

    unmount(outer)

    const environment = getNavigationEnvironment()
    expect(environment).toEqual({
      context: innerContext,
      router: innerRouter,
      dismiss: expect.any(Function),
    })
    expect(environment?.dismiss).not.toBe(outerDismiss)
    environment?.dismiss()
    expect(outerDismiss).not.toHaveBeenCalled()

    unmount(inner)
    expect(getNavigationEnvironment()).toBeNull()
  })

  it('keeps provider then HOC cleanup safe with omitted dismiss', () => {
    const providerContext = createContext('provider')
    const componentContext = createContext('component')
    const componentRouter = createRouter()
    const providerDismiss = vi.fn()
    const provider = createProvider(
      providerContext,
      createRouter(),
      providerDismiss
    )
    const component = HTML.div({ children: 'content' }).build()
    const wrapped = withNavigationEnvironment(component, {
      context: componentContext,
      router: componentRouter,
    })

    expect(getNavigationEnvironment()?.dismiss).toBe(providerDismiss)

    unmount(provider)

    const environment = getNavigationEnvironment()
    expect(environment).toEqual({
      context: componentContext,
      router: componentRouter,
      dismiss: expect.any(Function),
    })
    expect(environment?.dismiss).not.toBe(providerDismiss)
    environment?.dismiss()
    expect(providerDismiss).not.toHaveBeenCalled()

    unmount(wrapped)
    expect(getNavigationEnvironment()).toBeNull()
  })

  it('inherits context and state for a router-only provider', () => {
    const context = createContext('provider-context')
    const router = createRouter()
    _setNavigationEnvironmentContext(context)
    const derivedRouter = useNavigationEnvironmentRouter()
    const provider = NavigationEnvironmentProvider({ router })

    expect(useNavigationEnvironmentContext()).toBe(context)
    expect(useNavigationEnvironmentRouter()).toBe(router)
    expect(useNavigationEnvironmentState()).toEqual({
      canGoBack: false,
      canGoForward: false,
      currentPath: '/provider-context',
    })

    unmount(provider)

    expect(useNavigationEnvironmentContext()).toBe(context)
    expect(useNavigationEnvironmentRouter()).toBe(derivedRouter)
    expect(useNavigationEnvironmentState()?.currentPath).toBe(
      '/provider-context'
    )

    _setNavigationEnvironmentContext(null)
  })

  it('inherits context and state for a router-only HOC', () => {
    const context = createContext('hoc-context')
    const router = createRouter()
    _setNavigationEnvironmentContext(context)
    const derivedRouter = useNavigationEnvironmentRouter()
    const component = HTML.div({ children: 'content' }).build()
    const wrapped = withNavigationEnvironment(component, { router })

    expect(useNavigationEnvironmentContext()).toBe(context)
    expect(useNavigationEnvironmentRouter()).toBe(router)
    expect(useNavigationEnvironmentState()).toEqual({
      canGoBack: false,
      canGoForward: false,
      currentPath: '/hoc-context',
    })

    unmount(wrapped)

    expect(useNavigationEnvironmentContext()).toBe(context)
    expect(useNavigationEnvironmentRouter()).toBe(derivedRouter)
    expect(useNavigationEnvironmentState()?.currentPath).toBe('/hoc-context')

    _setNavigationEnvironmentContext(null)
  })

  it('preserves explicit context overrides and restores the outer context', () => {
    const outerContext = createContext('outer-context')
    const innerContext = createContext('inner-context')
    _setNavigationEnvironmentContext(outerContext)
    const outerRouter = useNavigationEnvironmentRouter()
    const provider = NavigationEnvironmentProvider({ context: innerContext })
    const innerRouter = useNavigationEnvironmentRouter()

    expect(useNavigationEnvironmentContext()).toBe(innerContext)
    expect(innerRouter).toBeDefined()
    expect(innerRouter).not.toBe(outerRouter)
    expect(useNavigationEnvironmentState()?.currentPath).toBe('/inner-context')

    unmount(provider)

    expect(useNavigationEnvironmentContext()).toBe(outerContext)
    expect(useNavigationEnvironmentRouter()).toBe(outerRouter)
    expect(useNavigationEnvironmentState()?.currentPath).toBe('/outer-context')

    _setNavigationEnvironmentContext(null)
  })

  it('keeps the context derived router after an explicit router frame is removed', () => {
    const context = createContext('derived-router')
    _setNavigationEnvironmentContext(context)
    const derivedRouter = useNavigationEnvironmentRouter()
    const provider = NavigationEnvironmentProvider({
      router: createRouter(),
    })

    _setNavigationEnvironmentContext(context)

    expect(useNavigationEnvironmentRouter()).toBe(derivedRouter)

    unmount(provider)

    expect(useNavigationEnvironmentContext()).toBe(context)
    expect(useNavigationEnvironmentRouter()).toBe(derivedRouter)
  })

  it('keeps explicit router ownership separate from context-only frames', () => {
    const context = createContext('nested-derived-router')
    _setNavigationEnvironmentContext(context)
    const derivedRouter = useNavigationEnvironmentRouter()
    const explicitRouter = createRouter()
    const explicitProvider = NavigationEnvironmentProvider({
      context,
      router: explicitRouter,
    })
    const contextProvider = NavigationEnvironmentProvider({ context })

    expect(useNavigationEnvironmentRouter()).toBe(derivedRouter)

    unmount(contextProvider)
    expect(useNavigationEnvironmentRouter()).toBe(explicitRouter)

    unmount(explicitProvider)
    expect(useNavigationEnvironmentRouter()).toBe(derivedRouter)
  })

  it('uses cleared store state for nearest environment lookup', () => {
    const context = createContext('nearest-context')
    const component = HTML.div({ children: 'content' }).build()
    const wrapped = withNavigationEnvironment(component, { context })

    expect(NavigationEnvironmentUtils.findNearestEnvironment(wrapped)).toBe(
      context
    )

    clearNavigationEnvironment()

    expect(
      NavigationEnvironmentUtils.findNearestEnvironment(wrapped)
    ).toBeNull()
  })

  it('resolves nearest context from outer and explicit HOC frames', () => {
    const outerContext = createContext('outer-nearest')
    const innerContext = createContext('inner-nearest')
    const outer = NavigationEnvironmentProvider({ context: outerContext })
    const routerOnly = withNavigationEnvironment(
      HTML.div({ children: 'router-only' }).build(),
      { router: createRouter() }
    )

    expect(NavigationEnvironmentUtils.findNearestEnvironment(routerOnly)).toBe(
      outerContext
    )
    expect(useNavigationEnvironmentContext()).toBe(outerContext)

    unmount(routerOnly)

    const explicit = withNavigationEnvironment(
      HTML.div({ children: 'explicit' }).build(),
      { context: innerContext }
    )
    expect(NavigationEnvironmentUtils.findNearestEnvironment(explicit)).toBe(
      innerContext
    )
    expect(useNavigationEnvironmentContext()).toBe(innerContext)

    unmount(explicit)

    expect(NavigationEnvironmentUtils.findNearestEnvironment(explicit)).toBe(
      outerContext
    )
    expect(useNavigationEnvironmentContext()).toBe(outerContext)

    unmount(outer)
    expect(
      NavigationEnvironmentUtils.findNearestEnvironment(explicit)
    ).toBeNull()
  })

  it('removes a HOC frame before a throwing component cleanup', () => {
    const component = HTML.div({ children: 'content' }).build()
    const existingCleanup = vi.fn(() => {
      throw new Error('plain cleanup failed')
    })
    component.cleanup = [existingCleanup]
    const wrapped = withNavigationEnvironment(component, {
      context: createContext('plain-cleanup'),
    })

    expect(() => wrapped.cleanup?.forEach(cleanup => cleanup())).toThrow(
      'plain cleanup failed'
    )

    expect(existingCleanup).toHaveBeenCalledTimes(1)
    expect(getNavigationEnvironment()).toBeNull()
  })

  it('removes a HOC frame when legacy cleanup throws', () => {
    const existingCleanup = vi.fn(() => {
      throw new Error('legacy cleanup failed')
    })
    const component = { _cleanup: existingCleanup } as any
    const wrapped = withNavigationEnvironment(component, {
      context: createContext('legacy-cleanup'),
    })

    expect(() => (wrapped as any)._cleanup()).toThrow('legacy cleanup failed')

    expect(existingCleanup).toHaveBeenCalledTimes(1)
    expect(getNavigationEnvironment()).toBeNull()
  })

  it('preserves normal cleanup behavior for plain and legacy lifecycles', () => {
    const existingCleanup = vi.fn()
    const legacyCleanup = vi.fn()
    const component = {
      cleanup: [existingCleanup],
      _cleanup: legacyCleanup,
    } as any
    const wrapped = withNavigationEnvironment(component, {
      context: createContext('normal-cleanup'),
    })

    wrapped.cleanup?.forEach(cleanup => cleanup())

    expect(existingCleanup).toHaveBeenCalledTimes(1)
    expect(legacyCleanup).not.toHaveBeenCalled()
    expect(getNavigationEnvironment()).toBeNull()

    ;(wrapped as any)._cleanup()

    expect(legacyCleanup).toHaveBeenCalledTimes(1)
    expect(getNavigationEnvironment()).toBeNull()
  })
})
