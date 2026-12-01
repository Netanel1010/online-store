import { Router } from 'express'
import { parseProductListQuery } from './listQuery.ts'
import { parseProductId } from './schemas.ts'
import type { ProductService } from './service.ts'

/**
 * How long a browser may keep an answer. The catalog changes rarely, and the API runs on a host that
 * falls asleep: for a minute a repeated read is answered without asking, and for an hour after that
 * the browser shows what it has at once while it asks again in the background (which also wakes the
 * host). A returning visitor therefore does not wait for a sleeping API. It is set on a successful
 * answer only, so an error is never kept.
 */
export const PRODUCT_CACHE_CONTROL = 'public, max-age=60, stale-while-revalidate=3600'

/**
 * On its own, `Cache-Control` loses its `stale-while-revalidate` on Vercel: the CDN uses it and takes it
 * out. With a header of its own for the CDN, the browser gets `Cache-Control` as it is written here.
 * Other hosts give this header no meaning.
 */
const PRODUCT_CACHE_HEADERS = {
  'Cache-Control': PRODUCT_CACHE_CONTROL,
  'Vercel-CDN-Cache-Control': PRODUCT_CACHE_CONTROL,
}

/**
 * `GET /api/categories`: how many products each category has, for the category links of the
 * storefront, so that counting them never takes the whole catalog.
 */
export function createCategoriesRouter(service: ProductService) {
  const router = Router()

  router.get('/', async (_req, res) => {
    const items = (await service.categoryCounts()).map(({ category, count }) => ({
      id: category,
      count,
    }))
    res.set(PRODUCT_CACHE_HEADERS).json({ items })
  })

  return router
}

/** HTTP only: read the request, call the service, send what it returns. */
export function createProductsRouter(service: ProductService) {
  const router = Router()

  router.get('/', async (req, res) => {
    const page = await service.list(parseProductListQuery(req.query))
    res.set(PRODUCT_CACHE_HEADERS).json(page)
  })

  router.get('/:id', async (req, res) => {
    const product = await service.get(parseProductId(req.params.id))
    res.set(PRODUCT_CACHE_HEADERS).json(product)
  })

  return router
}
