import { openShortLink } from '~/lib/gmaps/open-short-link'
import { createPlanner } from '~/lib/planner'
import { fetchRoads } from '~/lib/routing/roads'
import { fetchRoute } from '~/lib/routing/valhalla'

/** Planner dengan jaringan sungguhan: server situs ini untuk short link, Valhalla untuk rute. */
export function usePlanner() {
  const { routingUrl, routingClientId } = useRuntimeConfig().public
  const valhalla = { baseUrl: routingUrl, clientId: routingClientId }
  return createPlanner({
    expand: shortLink => openShortLink(shortLink),
    route: request => fetchRoute(request, valhalla),
    roads: route => fetchRoads(route, valhalla),
  })
}
