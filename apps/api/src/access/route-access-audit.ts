import type { INestApplication } from '@nestjs/common';
import { PATH_METADATA } from '@nestjs/common/constants';
import { ModulesContainer, Reflector } from '@nestjs/core';
import { ACCESS_RULE_KEY, type AccessRule, CONSOLE_ROLES, IS_PUBLIC_KEY } from '@whitebank-lending-mvp/core';

export interface RouteAccessProblem {
  readonly route: string;
  readonly problem: string;
}

type Controller = new (...args: never[]) => object;

/**
 * Lists every route handler that has no access rule, or whose rule names no
 * roles or roles outside its console (design D3). Run at start-up and in a
 * test, so a new endpoint without @Public or @Access cannot ship. Handlers a
 * controller inherits from a base class are checked too.
 */
export function auditRouteAccess(app: INestApplication): RouteAccessProblem[] {
  const reflector = app.get(Reflector);
  return controllersIn(app).flatMap((controller) =>
    handlerNames(controller).flatMap((name) => auditHandler(reflector, controller, name)),
  );
}

function controllersIn(app: INestApplication): Controller[] {
  return [...app.get(ModulesContainer).values()]
    .flatMap((module) => [...module.controllers.values()])
    .map((wrapper) => wrapper.metatype)
    .filter((metatype): metatype is Controller => typeof metatype === 'function');
}

/** Own and inherited method names, up to (not including) Object. */
function handlerNames(controller: Controller): string[] {
  const names = new Set<string>();
  for (let proto: object | null = controller.prototype as object; proto && proto !== Object.prototype; proto = Object.getPrototypeOf(proto) as object | null) {
    Object.getOwnPropertyNames(proto).forEach((name) => names.add(name));
  }
  names.delete('constructor');
  return [...names];
}

function auditHandler(reflector: Reflector, controller: Controller, name: string): RouteAccessProblem[] {
  const handler = (controller.prototype as Record<string, unknown>)[name];
  if (typeof handler !== 'function' || reflector.get<unknown>(PATH_METADATA, handler) === undefined) {
    return [];
  }
  const route = `${controller.name}.${name}`;
  const targets = [handler, controller];
  const isPublic = reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC_KEY, targets) === true;
  const rule = reflector.getAllAndOverride<AccessRule | undefined>(ACCESS_RULE_KEY, targets);
  const problem = describeProblem(isPublic, rule);
  return problem ? [{ route, problem }] : [];
}

function describeProblem(isPublic: boolean, rule: AccessRule | undefined): string | undefined {
  if (!rule) {
    return isPublic ? undefined : 'has neither @Public nor @Access';
  }
  if (rule.roles.length === 0) {
    return 'names no roles, so nobody could call it';
  }
  if (!rule.roles.every((role) => CONSOLE_ROLES[rule.console].includes(role))) {
    return `names roles outside the ${rule.console} console`;
  }
  return undefined;
}
