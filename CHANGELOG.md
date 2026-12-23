# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

### Added

- ActivityWatch in Gladys: one device per computer an ActivityWatch server
  reports, with the presence at the keyboard (away after a while without
  input, or when the computer is off), the foreground application, the active
  time today and, as options, the window title (off by default) and the time
  in a category of the ActivityWatch web UI.
- Several servers in one installation (one per computer), and the optional
  API key of ActivityWatch 0.14.
- Scene triggers "Back at the computer" and "Away from the computer", for one
  computer or all, and the scene action "Read the computer activity" (a
  sentence and the figures, for a message or a voice announcement).
- Dashboard widget "Computers": active time today, the chosen category, the
  last 7 days and one line per computer.
- Texts and documentation in English, French, German and Spanish.
