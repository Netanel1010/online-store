import { Link } from 'react-router'
import { paths } from '@/app/paths'
import { ChevronEndIcon } from '@/components/icons'
import { useProductsByIds } from '@/features/products/useProductsByIds'
import { assetUrl } from '@/lib/assets'
import { formatPrice } from '@/lib/format'
import { IMAGE_SIZE } from '@/lib/imageSizes'

const cardClass =
  'flex min-h-20 items-center gap-3 rounded-2xl bg-(--chat-soft) p-2 transition-[background-color,scale] hover:bg-(--chat-soft-hover) motion-safe:active:scale-[0.98]'

/**
 * The products an answer names, as cards. The name, the picture and the price come from the catalog
 * and not from what the model wrote, so a card always shows the price of the store.
 */
export function ChatProducts({ ids, onFollow }: { ids: string[]; onFollow: () => void }) {
  const state = useProductsByIds(ids)
  const found = state.status === 'ready' ? state.products : []

  return (
    <ul className="space-y-2" aria-label="מוצרים בתשובה">
      {ids.map((id) => {
        const product = found.find((entry) => entry.id === id)
        // While the catalog answers, and if it cannot, the link works all the same.
        return (
          <li key={id}>
            <Link to={paths.product(id)} onClick={onFollow} className={cardClass}>
              {product ? (
                <img
                  src={assetUrl(product.images.card)}
                  alt=""
                  {...IMAGE_SIZE.productPicture}
                  decoding="async"
                  className="size-16 shrink-0 rounded-xl bg-white object-contain p-1"
                />
              ) : (
                <span className="size-16 shrink-0 rounded-xl bg-(--chat-soft-hover)" />
              )}
              <span className="min-w-0 flex-1">
                {product ? (
                  <>
                    <span className="line-clamp-2 text-sm leading-snug font-semibold">
                      {product.name}
                    </span>
                    <span
                      className={`mt-1 block font-bold ${product.price.original ? 'text-(--chat-sale)' : 'text-(--chat-accent)'}`}
                    >
                      {formatPrice(product.price.current)}
                      {product.price.original !== undefined && (
                        <del className="ms-2 text-sm font-normal text-(--chat-muted)">
                          <span className="sr-only">מחיר קודם: </span>
                          {formatPrice(product.price.original)}
                        </del>
                      )}
                    </span>
                  </>
                ) : (
                  <span className="text-sm font-semibold">
                    לעמוד המוצר <span dir="ltr">{id}</span>
                  </span>
                )}
              </span>
              <ChevronEndIcon className="size-5 shrink-0 text-(--chat-muted) rtl:-scale-x-100" />
            </Link>
          </li>
        )
      })}
    </ul>
  )
}
