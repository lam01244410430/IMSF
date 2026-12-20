import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Marquee } from '../components/magic-ui/Marquee'
import { useLanguage } from '../lib/i18n'
import { fetchRecipes, type RecipeListItem } from '../lib/recipes'
import { landingCopy } from './landing-copy'
import { recipeThumbnail } from './recipe-thumbnail'
import './landing-recipes.css'

function thumbnails(item: RecipeListItem) {
  if (!item.title.trim() || !item.id || !item.cover_image) return null
  const mobile = recipeThumbnail(item.cover_image, 256)
  const desktop = recipeThumbnail(item.cover_image, 320)
  if (!mobile || !desktop) return null
  return { id: item.id, title: item.title, src: desktop, srcSet: desktop === mobile ? undefined : `${mobile} 256w, ${desktop} 320w` }
}

type RecipeWithCover = NonNullable<ReturnType<typeof thumbnails>>
const sizes = '(max-width: 767px) 240px, 300px'

export default function CommunityRecipes() {
  const { t, lang } = useLanguage()
  const copy = landingCopy[lang]
  const [recipes, setRecipes] = useState<RecipeWithCover[]>([])
  useEffect(() => {
    let cancelled = false
    fetchRecipes({ limit: 10 })
      .then(async ({ items }) => {
        const available = await Promise.all(items.map(async (item) => {
          const cover = thumbnails(item)
          if (!cover) return null
          const image = new Image()
          if (cover.srcSet) {
            image.sizes = sizes
            image.srcset = cover.srcSet
          }
          image.src = cover.src
          try {
            await image.decode()
            return cover
          } catch {
            return null
          }
        }))
        if (!cancelled) setRecipes(available.filter((item) => item !== null).slice(0, 6))
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [])
  if (!recipes.length) return null

  const cardContent = (recipe: RecipeWithCover) => <>
    <img
      src={recipe.src} srcSet={recipe.srcSet} sizes={recipe.srcSet ? sizes : undefined} width={320} height={180} alt="" decoding="async"
      onError={() => setRecipes((current) => current.filter(({ id }) => id !== recipe.id))}
    />
    <span dir="auto">{recipe.title}</span>
  </>
  const links = recipes.map((recipe) => (
    <Link className="showcase-recipe-card" key={recipe.id} to={`/blog/${encodeURIComponent(recipe.id)}`}>{cardContent(recipe)}</Link>
  ))
  return (
    <section className="showcase-recipes" aria-labelledby="showcase-recipes-title">
      <div className="showcase-container">
        <p className="showcase-eyebrow">{t['nav.recipes']}</p>
        <h2 id="showcase-recipes-title">{copy.recipes}</h2>
        <Link className="showcase-recipe-browse" to="/blog">{copy.recipeLink} <span aria-hidden="true">↗</span></Link>
        {recipes.length >= 5
          ? <Marquee pause={copy.pause} play={copy.play} clone={recipes.map((recipe) => <div className="showcase-recipe-card" role="listitem" key={recipe.id}>{cardContent(recipe)}</div>)}>{links}</Marquee>
          : <div className="showcase-recipe-grid">{links}</div>}
      </div>
    </section>
  )
}
