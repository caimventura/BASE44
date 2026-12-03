import { useEffect, useMemo, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Link } from '../lib/router.jsx'
import { Spinner } from '../components/ui.jsx'

const DOCS_ENDPOINT = '/api/public/documentacao'

function slugify(text) {
  return String(text)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

// Texto simples de um heading (que pode conter <code> ou <strong>).
function flatten(children) {
  if (typeof children === 'string' || typeof children === 'number') return String(children)
  if (Array.isArray(children)) return children.map(flatten).join('')
  if (children?.props?.children) return flatten(children.props.children)
  return ''
}

const components = {
  h2: ({ children }) => <h2 id={slugify(flatten(children))}>{children}</h2>,
  h3: ({ children }) => <h3 id={slugify(flatten(children))}>{children}</h3>,
  table: ({ children }) => (
    <div className="prose__scroll">
      <table>{children}</table>
    </div>
  ),
  a: ({ href, children }) => {
    const external = /^https?:/i.test(href || '')
    return (
      <a
        href={href}
        target={external ? '_blank' : undefined}
        rel={external ? 'noreferrer noopener' : undefined}
      >
        {children}
      </a>
    )
  },
}

export default function Documentation() {
  const [markdown, setMarkdown] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    fetch(DOCS_ENDPOINT)
      .then((response) => {
        if (!response.ok) throw new Error('Não foi possível carregar a documentação.')
        return response.text()
      })
      .then((text) => {
        if (active) setMarkdown(text)
      })
      .catch((err) => {
        if (active) setError(err.message)
      })
    return () => {
      active = false
    }
  }, [])

  const toc = useMemo(() => {
    const items = []
    for (const line of markdown.split('\n')) {
      const match = line.match(/^(#{2,3})\s+(.+)$/)
      if (!match) continue
      const text = match[2].replace(/[`*]/g, '').trim()
      items.push({ level: match[1].length, text, id: slugify(text) })
    }
    return items
  }, [markdown])

  return (
    <div className="docpage">
      <header className="docpage__bar">
        <Link to="/" className="brand" aria-label="NETLAB ACADEMY">
          <span className="brand__mark" aria-hidden="true">
            <svg viewBox="0 0 32 32" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="16" cy="6" r="3" />
              <circle cx="6" cy="24" r="3" />
              <circle cx="26" cy="24" r="3" />
              <path d="M16 9v6M14 14l-6 7M18 14l6 7" />
            </svg>
          </span>
          <span className="brand__text">
            <strong>NETLAB</strong>
            <span>ACADEMY</span>
          </span>
        </Link>
        <div className="docpage__actions">
          <a className="btn btn--primary btn--tiny" href={`${DOCS_ENDPOINT}?download=1`}>
            Descarregar .md
          </a>
          <Link className="btn btn--tiny docpage__back" to="/">
            Entrar na aplicação
          </Link>
        </div>
      </header>

      <div className="docpage__body">
        <aside className="docpage__toc" aria-label="Índice">
          <p className="docpage__toc-title">Índice</p>
          <nav>
            {toc.map((item) => (
              <a
                key={item.id}
                href={`#${item.id}`}
                className={`docpage__toc-link${item.level === 3 ? ' docpage__toc-link--sub' : ''}`}
              >
                {item.text}
              </a>
            ))}
          </nav>
        </aside>

        <article className="prose">
          <p className="docpage__eyebrow">Documentação técnica</p>
          {error && <p className="form-error" role="alert">{error}</p>}
          {!markdown && !error && <Spinner label="A carregar a documentação…" />}
          {markdown && (
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
              {markdown}
            </ReactMarkdown>
          )}
        </article>
      </div>

      <footer className="docpage__footer">
        <span>NETLAB ACADEMY · documentação técnica pública</span>
        <span>Sem credenciais privadas nem dados de utilizadores.</span>
      </footer>
    </div>
  )
}
