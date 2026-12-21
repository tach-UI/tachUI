/**
 * Navigation Environment System
 *
 * Implements SwiftUI-style environment-based navigation state management
 * for automatic context sharing and navigation coordination.
 */

import type { ComponentInstance } from '@tachui/core'
import type { NavigationContext, NavigationRouter } from './types'
import { createNavigationRouter } from './navigation-router'

/**
 * Navigation environment state
 */
interface NavigationEnvironmentState {
  context: NavigationContext | null
  router: NavigationRouter | null
  stackId: string | null
  dismiss: () => void
}

const noopDismiss = (): void => {}

/**
 * Global navigation environment store
 * TODO: Replace with proper TachUI environment system when available
 */
interface NavigationEnvironmentFrame {
  context?: NavigationContext | null
  router?: NavigationRouter | null
  dismiss?: () => void
}

type NavigationEnvironmentFrameKind = 'context' | 'dismiss' | 'environment'

class NavigationEnvironmentStore {
  private _currentState: NavigationEnvironmentState = {
    context: null,
    router: null,
    stackId: null,
    dismiss: noopDismiss,
  }

  private _listeners: Set<(state: NavigationEnvironmentState) => void> =
    new Set()
  private _frameStack: NavigationEnvironmentFrame[] = []
  private _frameKinds = new WeakMap<
    NavigationEnvironmentFrame,
    NavigationEnvironmentFrameKind
  >()
  private _routerContextRef: NavigationContext | null = null
  private _routerRef: NavigationRouter | null = null

  /**
   * Get the current navigation state
   */
  get currentState(): NavigationEnvironmentState {
    return { ...this._currentState }
  }

  hasEnvironment(): boolean {
    return this._frameStack.length > 0
  }

  private _getRouter(context: NavigationContext): NavigationRouter {
    if (this._routerContextRef !== context || !this._routerRef) {
      this._routerContextRef = context
      this._routerRef = createNavigationRouter(context)
    }
    return this._routerRef
  }

  private _resolveContext(): NavigationContext | null {
    for (let index = this._frameStack.length - 1; index >= 0; index--) {
      const context = this._frameStack[index].context
      if (context !== undefined) {
        return context
      }
    }
    return null
  }

  private _resolveRouter(): NavigationRouter | null {
    for (let index = this._frameStack.length - 1; index >= 0; index--) {
      const router = this._frameStack[index].router
      if (router !== undefined) {
        return router
      }
    }
    const context = this._resolveContext()
    return context ? this._getRouter(context) : null
  }

  private _resolveDismiss(): () => void {
    for (let index = this._frameStack.length - 1; index >= 0; index--) {
      const dismiss = this._frameStack[index].dismiss
      if (dismiss !== undefined) {
        return dismiss
      }
    }
    return noopDismiss
  }

  private _syncState(): void {
    const context = this._resolveContext()
    const router = this._resolveRouter()
    this._currentState = {
      context,
      router,
      stackId: context?.navigationId || null,
      dismiss: this._resolveDismiss(),
    }
    this._routerContextRef = context
    this._routerRef = router
  }

  private _removeFrame(frame: NavigationEnvironmentFrame): void {
    const stackIndex = this._frameStack.indexOf(frame)
    if (stackIndex < 0) {
      return
    }
    this._frameStack.splice(stackIndex, 1)
    this._syncState()
    this._notifyListeners()
  }

  private _pushFrame(
    frame: NavigationEnvironmentFrame,
    kind: NavigationEnvironmentFrameKind
  ): () => void {
    this._frameKinds.set(frame, kind)
    this._frameStack.push(frame)
    if (frame.context && frame.router) {
      this._routerContextRef = frame.context
      this._routerRef = frame.router
    }
    this._syncState()
    this._notifyListeners()

    return () => {
      this._removeFrame(frame)
    }
  }

  /**
   * Push an environment frame and return its reference-based cleanup.
   */
  pushFrame(frame: NavigationEnvironmentFrame): () => void {
    const resolvedFrame: NavigationEnvironmentFrame = { ...frame }
    if (frame.context !== undefined && frame.router === undefined) {
      resolvedFrame.router = frame.context
        ? this._getRouter(frame.context)
        : null
    }
    return this._pushFrame(resolvedFrame, 'environment')
  }

  /**
   * Set the current navigation context
   */
  setContext(context: NavigationContext | null): void {
    if (context) {
      this._pushFrame(
        {
          context,
          router: this._getRouter(context),
        },
        'context'
      )
      return
    }

    let stackIndex = this._frameStack.length - 1
    while (
      stackIndex >= 0 &&
      this._frameKinds.get(this._frameStack[stackIndex]) !== 'context'
    ) {
      stackIndex--
    }
    if (stackIndex >= 0) {
      this._removeFrame(this._frameStack[stackIndex])
    }
  }

  pushDismiss(dismiss: () => void): () => void {
    return this._pushFrame({ dismiss }, 'dismiss')
  }

  /**
   * Get the current navigation context
   */
  getContext(): NavigationContext | null {
    return this._currentState.context
  }

  /**
   * Get the current navigation router
   */
  getRouter(): NavigationRouter | null {
    return this._currentState.router
  }

  /**
   * Subscribe to navigation state changes
   */
  subscribe(listener: (state: NavigationEnvironmentState) => void): () => void {
    this._listeners.add(listener)
    return () => {
      this._listeners.delete(listener)
    }
  }

  /**
   * Clear all navigation state
   */
  clear(): void {
    this._frameStack = []
    this._frameKinds = new WeakMap()
    this._routerContextRef = null
    this._routerRef = null
    this._syncState()
    this._notifyListeners()
  }

  /**
   * Get debug information
   */
  getDebugInfo(): any {
    return {
      currentStackId: this._currentState.stackId,
      stackDepth: this._frameStack.length,
      hasContext: !!this._currentState.context,
      hasRouter: !!this._currentState.router,
      contextStack: this._frameStack
        .filter(frame => frame.context)
        .map(frame => ({
          id: frame.context!.navigationId,
          currentPath: frame.context!.currentPath,
          stackSize: frame.context!.stack.length,
        })),
    }
  }

  /**
   * Notify all listeners of state changes
   */
  private _notifyListeners(): void {
    const state = this.currentState
    this._listeners.forEach(listener => {
      try {
        listener(state)
      } catch (error) {
        console.error('Navigation environment listener error:', error)
      }
    })
  }
}

// Global instance
const navigationEnvironment = new NavigationEnvironmentStore()

/**
 * Set the current navigation context (internal use)
 * @internal
 */
export function _setNavigationEnvironmentContext(
  context: NavigationContext | null
): void {
  navigationEnvironment.setContext(context)
}

export function _pushNavigationEnvironmentDismiss(
  dismiss: () => void
): () => void {
  return navigationEnvironment.pushDismiss(dismiss)
}

/**
 * Get the current navigation context from environment
 */
export function useNavigationEnvironmentContext(): NavigationContext | null {
  return navigationEnvironment.currentState.context || null
}

/**
 * Get the current navigation router from environment
 */
export function useNavigationEnvironmentRouter(): NavigationRouter | null {
  return navigationEnvironment.currentState.router || null
}

/**
 * Subscribe to navigation environment changes
 */
export function useNavigationEnvironmentState():
  | {
      canGoBack: boolean
      canGoForward: boolean
      currentPath: string
    }
  | undefined {
  const context = navigationEnvironment.currentState.context
  if (!context) {
    return undefined
  }

  return {
    canGoBack: context.canGoBack || false,
    canGoForward: context.canGoForward || false,
    currentPath: context.currentPath || '/',
  }
}

export function useNavigationEnvironment(): {
  context: NavigationContext | null
  router: NavigationRouter | null
  dismiss: () => void
} {
  const current = navigationEnvironment.currentState
  return {
    context: current.context || null,
    router: current.router || null,
    dismiss: current.dismiss,
  }
}

/**
 * Navigation environment provider component
 *
 * This would ideally integrate with TachUI's environment system,
 * but for now provides a wrapper that ensures child components
 * have access to the navigation context.
 */
export function NavigationEnvironmentProvider({
  children,
  context,
  router,
  dismiss,
}: {
  children?: ComponentInstance[]
  context?: NavigationContext
  router?: NavigationRouter
  dismiss?: () => void
}): ComponentInstance {
  const removeFrame =
    context || router || dismiss
      ? navigationEnvironment.pushFrame({
          context,
          router,
          dismiss,
        })
      : () => {}

  // Create a wrapper component that provides the environment
  const provider = {
    id: `nav-env-${Date.now()}`,
    type: 'component',
    props: {
      navigationContext: context,
      navigationRouter: router,
      _environmentProvider: true,
    },
    children: children || [],
    render: () => ({
      type: 'div',
      props: { children: children || [] },
      children: [],
    }),

    // Cleanup only this provider's frame when it is unmounted
    cleanup: [removeFrame],
    _cleanup: removeFrame,
  }

  return provider as any
}

/**
 * Navigation environment modifier
 *
 * Adds navigation environment capabilities to any component
 */
export function withNavigationEnvironment(
  component: ComponentInstance,
  environment: {
    context?: NavigationContext
    router?: NavigationRouter
    dismiss?: () => void
  }
): ComponentInstance {
  if (!component) {
    return component
  }

  // Store the navigation environment on the component
  ;(component as any)._navigationEnvironment = {
    context: environment.context || null,
    router: environment.router || null,
    provided: true,
  }

  const removeFrame = navigationEnvironment.pushFrame({
    context: environment.context,
    router: environment.router,
    dismiss: environment.dismiss,
  })
  component.cleanup = component.cleanup || []
  component.cleanup.push(removeFrame)

  // Support both the standard lifecycle and the legacy provider cleanup hook.
  const existingCleanup = (component as any)._cleanup
  ;(component as any)._cleanup = () => {
    existingCleanup?.()
    removeFrame()
  }

  return component
}

/**
 * Check if navigation environment exists
 */
export function hasNavigationEnvironment(): boolean {
  return navigationEnvironment.hasEnvironment()
}

/**
 * Get navigation environment
 */
export function getNavigationEnvironment(): {
  context: NavigationContext | null
  router: NavigationRouter | null
  dismiss: () => void
} | null {
  if (!navigationEnvironment.hasEnvironment()) {
    return null
  }

  const current = navigationEnvironment.currentState
  return {
    context: current.context || null,
    router: current.router || null,
    dismiss: current.dismiss || noopDismiss,
  }
}

/**
 * Clear all navigation environment state
 */
export function clearNavigationEnvironment(): void {
  navigationEnvironment.clear()
}

/**
 * Get navigation environment debug information
 */
export function getNavigationEnvironmentDebugInfo(): any {
  return navigationEnvironment.getDebugInfo()
}

/**
 * Navigation environment utilities
 */
export const NavigationEnvironmentUtils = {
  /**
   * Find the nearest navigation environment in component tree
   */
  findNearestEnvironment(component: any): NavigationContext | null {
    // Walk up the component tree looking for navigation environment
    let current = component
    while (current) {
      if (current && current._navigationEnvironment) {
        return current._navigationEnvironment.context || null
      }
      current = current.parent || current._parent
    }

    // Fall back to global environment
    return useNavigationEnvironmentContext()
  },

  /**
   * Create a navigation environment scope
   */
  createScope(context: NavigationContext): {
    enter: () => void
    exit: () => void
    context: NavigationContext
  } {
    return {
      context,
      enter: () => _setNavigationEnvironmentContext(context),
      exit: () => _setNavigationEnvironmentContext(null),
    }
  },

  /**
   * Wrap a function with navigation environment context
   */
  withEnvironment<T extends any[], R>(
    context: NavigationContext,
    fn: (...args: T) => R
  ): (...args: T) => R {
    return (...args: T): R => {
      const scope = NavigationEnvironmentUtils.createScope(context)
      scope.enter()
      try {
        return fn(...args)
      } finally {
        scope.exit()
      }
    }
  },
}
