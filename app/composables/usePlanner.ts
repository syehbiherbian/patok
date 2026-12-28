import { openShortLink } from '~/lib/gmaps/open-short-link'
import { createPlanner } from '~/lib/planner'
import { fetchRoute } from '~/lib/routing/valhalla'

/** Planner dengan jaringan sungguhan: server situs ini untuk short link, Valhalla untuk rute. */
export function usePlanner() {
  const { routingUrl, routingClientId } = useRuntimeConfig().public
  return createPlanner({
    expand: shortLink => openShortLink(shortLink),
    route: request => fetchRoute(request, { baseUrl: routingUrl, clientId: routingClientId }),
  })
}
