import type { Phase } from './session'

export const domainKey = 'pennyBlockedDomains'
export const defaultDomains = ['youtube.com', 'x.com', 'reddit.com', 'tiktok.com', 'instagram.com']
export const pausePath = '/index.html?pause=1'

export function parseDomains(input: string): string[] {
  const domains = [...new Set(input.toLowerCase().split(/[\s,]+/).filter(Boolean).map(domain => domain.replace(/\.$/, '')))]
  const valid = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/
  if (domains.length > 100 || domains.some(domain => !valid.test(domain))) {
    throw new Error('Enter up to 100 domains, such as youtube.com, without URLs or wildcards.')
  }
  return domains
}

export function matchesDomain(url: string, domains: string[]) {
  const parsed = new URL(url)
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false
  const hostname = parsed.hostname.replace(/\.$/, '')
  return domains.some(domain => hostname === domain || hostname.endsWith(`.${domain}`))
}

export function rulesFor(phase: Phase, domains: string[]): chrome.declarativeNetRequest.Rule[] {
  if (phase !== 'FOCUS' && phase !== 'CARE_LOCK' && phase !== 'REWARD_SLIDE') return []
  if (!domains.length) return []
  return [{
    id: 1,
    action: {
      type: 'redirect' as chrome.declarativeNetRequest.RuleActionType,
      redirect: { extensionPath: pausePath },
    },
    condition: {
      requestDomains: domains,
      resourceTypes: ['main_frame' as chrome.declarativeNetRequest.ResourceType],
    },
  }]
}
