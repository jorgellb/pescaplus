import Link from 'next/link'
import type { Product } from '@/types'
import { fishingLabel } from '@/lib/fishing'
import { proxiedImage } from '@/lib/img-proxy'
import ProductImage from './ProductImage'
import FavoriteButton from './FavoriteButton'
import Icon from '@/components/icons/Icon'

type ProductCardProps = Pick<
  Product,
  'id' | 'title' | 'imageUrl' | 'price' | 'currency' | 'rating' | 'reviews' | 'typeFishing'
> &
  Partial<Pick<Product, 'videoUrl' | 'inStock'>>

export default function ProductCard({
  id,
  title,
  imageUrl,
  price,
  currency,
  rating,
  reviews,
  typeFishing,
  videoUrl,
  inStock,
}: ProductCardProps) {
  const soldOut = inStock === false
  const src = proxiedImage(imageUrl, title)
  return (
    <div className="group relative flex flex-col h-full bg-paper border border-ink/10 rounded-2xl overflow-hidden shadow-hard hover-shift">
      {/* Image */}
      <div className="relative aspect-square overflow-hidden bg-ink/[0.05]">
        <ProductImage
          src={src}
          alt={title}
          sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 22vw"
          className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
        />
        <Link href={`/products/${id}`} className="absolute inset-0 z-10" aria-label={title} />
        <span className="absolute top-2.5 left-2.5 z-20 pointer-events-none bg-ink/85 text-paper text-[10px] font-semibold st px-2.5 py-1 rounded-full backdrop-blur-sm">
          {fishingLabel(typeFishing)}
        </span>
        {videoUrl && !soldOut && (
          <div className="absolute top-2.5 right-2.5 z-20 pointer-events-none">
            <span className="bg-paper/90 text-ink text-[10px] font-semibold px-2 py-1 rounded-full shadow-sm backdrop-blur-sm">
              ▶ Vídeo
            </span>
          </div>
        )}
        {soldOut && (
          <div className="absolute top-2.5 right-2.5 z-20 pointer-events-none">
            <span className="bg-ink/85 text-paper text-[10px] font-semibold st px-2 py-1 rounded-full backdrop-blur-sm">
              Agotado
            </span>
          </div>
        )}
        <FavoriteButton
          product={{ id, title, price, currency, imageUrl: src }}
          className="absolute bottom-2.5 right-2.5 z-20 shadow-sm"
        />
      </div>

      {/* Details */}
      <div className="p-4 flex flex-col flex-1">
        <Link href={`/products/${id}`} className="block flex-1">
          <h3 className="text-[15px] font-semibold text-ink group-hover:text-accent line-clamp-2 leading-snug tracking-tight transition-colors">
            {title}
          </h3>
        </Link>

        <div className="mt-2 flex items-center gap-1 font-mono text-[11px] text-ink/60">
          <Icon name="star" className="w-3 h-3 text-accent" />
          <span className="font-bold text-ink/80">{rating.toFixed(1)}</span>
          <span>· {reviews.toLocaleString('es-ES')} vend.</span>
        </div>

        <div className="mt-3 flex items-center justify-between gap-2 pt-3 border-t border-ink/10">
          <span className="font-display text-[26px] leading-none text-ink self-center">
            {price.toFixed(2)}
            <span className="text-sm align-top">{currency === 'EUR' ? '€' : ` ${currency}`}</span>
          </span>
          {soldOut ? (
            <Link
              href={`/products/${id}`}
              className="relative z-20 inline-flex items-center text-sm font-semibold text-ink border border-ink/12 px-3.5 py-2 rounded-lg hover:bg-ink hover:text-paper transition-colors"
            >
              Ver ficha
            </Link>
          ) : (
            <a
              href={`/go/${id}`}
              target="_blank"
              rel="noopener sponsored"
              className="relative z-20 inline-flex items-center text-sm font-semibold text-paper bg-ink hover:bg-accent px-3.5 py-2 rounded-lg transition-colors"
            >
              Comprar
            </a>
          )}
        </div>
      </div>
    </div>
  )
}
