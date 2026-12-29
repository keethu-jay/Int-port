import { lazy, Suspense } from 'react'
import { BrowserRouter, Routes, Route } from 'react-router-dom'
import CursorFollower from './components/CursorFollower'
import ErrorBoundary from './components/ErrorBoundary'
import Layout from './components/Layout'
import { MouseProvider } from './context/MouseContext'
import AboutPage from './pages/AboutPage'
import HomePage from './pages/HomePage'
import ProjectDetailPage from './pages/ProjectDetailPage'
import ProjectsPage from './pages/ProjectsPage'
import PublishedPage from './pages/PublishedPage'
import ResumePage from './pages/ResumePage'
import ResearchNotesPage from './pages/ResearchNotesPage'

// Loaded only when visited; the code for this tool lives in src/tools/audiobook.
const AudiobookPage = lazy(() => import('./tools/audiobook/AudiobookPage'))

function App() {
  return (
    <ErrorBoundary>
      <MouseProvider>
        <CursorFollower size={5} borderSize={18} />
        <BrowserRouter>
          <Routes>
            <Route
              path="/published/audiobook"
              element={
                <Suspense fallback={<div className="min-h-screen bg-page-bg" />}>
                  <AudiobookPage />
                </Suspense>
              }
            />
            <Route path="/" element={<Layout />}>
              <Route index element={<HomePage />} />
              <Route path="about" element={<AboutPage />} />
              <Route path="resume" element={<ResumePage />} />
              <Route path="projects" element={<ProjectsPage />} />
              <Route path="projects/:id" element={<ProjectDetailPage />} />
              <Route path="research-notes" element={<ResearchNotesPage />} />
              <Route path="published" element={<PublishedPage />} />
            </Route>
          </Routes>
        </BrowserRouter>
      </MouseProvider>
    </ErrorBoundary>
  )
}

export default App
