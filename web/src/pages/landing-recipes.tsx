import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Marquee } from '../components/magic-ui/Marquee'
import { useLanguage } from '../lib/i18n'
import { fetchRecipes, type RecipeListItem } from '../lib/recipes'
import { landingCopy } from './landing-copy'
import './landing-recipes.css'

type RecipeWithCover = RecipeListItem & { cover_image: string }

function hasCover(item: RecipeListItem): item is RecipeWithCover {
  return Boolean(item.title.trim() && item.id && item.cover_image && /^(https:\/\/|\/(?!\/))/.test(item.cover_image))
}

export default function CommunityRecipes() {
  const { t, lang } = useLanguage()
  const copy = landingCopy[lang]
  const [recipes, setRecipes] = useState<RecipeWithCover[]>([])
  useEffect(() => {
    let cancelled = false
    fetchRecipes({ limit: 6 })
      .then(async ({ items }) => {
        const available = await Promise.all(items.filter(hasCover).map(async (item) => {
          const image = new Image()
          image.src = item.cover_image
          try {
            await image.decode()
            return item
          } catch {
            return null
          }
        }))
        if (!cancelled) setRecipes(available.filter((item) => item !== null))
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [])
  if (!recipes.length) return null

  const cardContent = (recipe: RecipeWithCover) => <>
    <img
      src={recipe.cover_image} width={320} height={180} alt="" decoding="async"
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
