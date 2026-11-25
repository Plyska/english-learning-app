import { LazyMotion, domMax } from "framer-motion";
import { BrowserRouter, Link, Route, Routes } from "react-router-dom";
import { AppShell } from "@/widgets/app-shell/AppShell";
import { HomePage } from "@/pages/home";
import {
  CollectionDetails,
  CollectionsPage,
} from "@/pages/collections/ManageCollections";
import { StudySetup, StudyRoute } from "@/pages/collections/StudyPages";
import { BrowsePage } from "@/pages/collections/BrowsePage";
import { LessonsPage } from "@/pages/lessons/LessonsPage";
import { SubtitlesPage } from "@/pages/subtitles/SubtitlesPage";
import { VocabularyPage } from "@/pages/vocabulary/VocabularyPage";
import { ProgressPage } from "@/pages/progress/ProgressPage";
import { SettingsPage } from "@/pages/settings/SettingsPage";
import { SongDetails, SongsPage } from "@/pages/songs/SongPages";
import {
  EditLibrarySong,
  LibraryAnalysisPage,
} from "@/pages/songs/SongLibraryPages";
import { useTheme } from "./providers/theme";

export function App() {
  const { theme, changeTheme, message } = useTheme();
  return (
    <LazyMotion features={domMax} strict>
      <BrowserRouter>
        <Routes>
          <Route
            element={
              <AppShell
                dark={theme === "dark"}
                toggleTheme={() =>
                  changeTheme(theme === "light" ? "dark" : "light")
                }
              />
            }
          >
            <Route index element={<HomePage />} />
            <Route path="collections" element={<CollectionsPage />} />
            <Route path="collections/:id" element={<CollectionDetails />} />
            <Route path="collections/:id/practice" element={<StudySetup />} />
            <Route path="collections/:id/browse" element={<BrowsePage />} />
            <Route path="study/:sessionId" element={<StudyRoute />} />
            <Route path="songs" element={<SongsPage />} />
            <Route path="songs/:id" element={<SongDetails />} />
            <Route path="songs/:songId/edit" element={<EditLibrarySong />} />
            <Route
              path="songs/:songId/analyze"
              element={<LibraryAnalysisPage editing />}
            />
            <Route
              path="songs/:songId/analysis"
              element={<LibraryAnalysisPage editing={false} />}
            />
            <Route path="lessons" element={<LessonsPage />} />
            <Route path="subtitles" element={<SubtitlesPage />} />
            <Route path="vocabulary" element={<VocabularyPage />} />
            <Route path="progress" element={<ProgressPage />} />
            <Route
              path="settings"
              element={
                <SettingsPage
                  theme={theme}
                  changeTheme={changeTheme}
                  message={message}
                />
              }
            />
            <Route
              path="*"
              element={
                <div className="panel empty">
                  <h1>Сторінку не знайдено</h1>
                  <Link className="btn" to="/">
                    На головну
                  </Link>
                </div>
              }
            />
          </Route>
        </Routes>
      </BrowserRouter>
    </LazyMotion>
  );
}
