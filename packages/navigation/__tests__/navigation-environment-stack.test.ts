import { describe, expect, it, vi, afterEach } from 'vitest'
import { HTML } from '@tachui/primitives'
import {
  NavigationEnvironmentProvider,
  clearNavigationEnvironment,
  getNavigationEnvironment,
  withNavigationEnvironment,
} from '../src/navigation-environment'
import type { NavigationContext, NavigationRouter } from '../src/types'

function createContext(id: string): NavigationContext {
  return { navigationId: id } as NavigationContext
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
})
