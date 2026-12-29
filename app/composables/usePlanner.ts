import { openShortLink } from '~/lib/gmaps/open-short-link'
import { createPlanner } from '~/lib/planner'
import { fetchRoads } from '~/lib/routing/roads'
import { fetchTrace } from '~/lib/routing/trace'
import { fetchRoute } from '~/lib/routing/valhalla'
import { routeDrawing } from '~/lib/sketch/to-route'

/** Planner dengan jaringan sungguhan: server situs ini untuk short link, Valhalla untuk rute. */
export function usePlanner() {
  const { routingUrl, routingClientId } = useRuntimeConfig().public
  const valhalla = { baseUrl: routingUrl, clientId: routingClientId }
  return createPlanner({
    expand: shortLink => openShortLink(shortLink),
    route: request => fetchRoute(request, valhalla),
    draw: (mode, drawing) => routeDrawing(mode, drawing, {
      snap: snapInWorker,
      trace: (itsMode, points, isRough) => fetchTrace(itsMode, points, isRough, valhalla),
      route: request => fetchRoute(request, valhalla),
    }),
    roads: route => fetchRoads(route, valhalla),
  })
}
