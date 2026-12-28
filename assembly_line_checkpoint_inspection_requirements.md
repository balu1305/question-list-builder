# Assembly Line Checkpoint Inspection Application

## Product Requirements Document (PRD)

## 1. Objective

Develop a centralized, real-time web application to monitor
approximately 54 assembly-line inspection checkpoints for multiple
vehicles.

The application must allow multiple users to inspect and update
different vehicles, or different checkpoints of the same vehicle,
simultaneously. All inspection data must be stored centrally and
synchronized in real time so that every authorized user can see the
latest updates without manually refreshing the application.

Each vehicle must have its own inspection record, identified by its
Vehicle Number or Vehicle Identification Number (VIN).

## 2. Vehicle Management

1.  **Enter multiple vehicles:** Users must be able to enter multiple
    Vehicle Numbers / VINs into the application.
2.  **Generate inspection sheets:** The application must automatically
    create a separate inspection sheet containing all 54 predefined
    checkpoints for every newly entered VIN.
3.  **Retrieve existing inspections:** If a user enters a VIN that
    already exists in the system, the application must open that
    vehicle's previously saved inspection record instead of creating a
    duplicate record.
4.  **Track vehicles in parallel:** The application must support
    multiple vehicles being inspected at the same time through a common
    dashboard.

## 3. Checkpoint Inspection

5.  **Preload checkpoints:** Every vehicle inspection sheet must contain
    all 54 dedicated checkpoints by default.
6.  **Provide four checkpoint statuses:** Each checkpoint must have
    exactly one selectable status at a time. The available statuses and
    their display colours must be:
    -   **OK -- Green**
    -   **Not OK -- Red**
    -   **Minor Issue -- Yellow**
    -   **NA -- Grey**

    The default status for every checkpoint must be **Not Checked**. Not
    Checked is the initial state, not one of the four selectable
    inspection outcomes.
7.  **Single status selection:** Only one status may be selected for a
    checkpoint at any given time.
8.  **Checkpoint-level remarks:** Every checkpoint must have its own
    comments / remarks field.
9.  **Mandatory remarks for issues:** Comments must be mandatory when a
    checkpoint is marked **Not OK** or **Minor Issue**.
10. **Optional remarks and measurements:** Comments and measurement
    values must be optional for checkpoints marked **OK** or **NA**.
11. **Edit existing inspection data:** Authorized users must be able to
    edit or overwrite previously entered checkpoint statuses, comments
    and measurement values.

## 4. Inspection Sheet and Dashboard

12. **Excel-like inspection sheet:** Provide an inspection sheet with a
    familiar, Excel-like layout that supports scrolling through all 54
    checkpoints for an individual VIN.
13. **Common vehicle dashboard:** Display all active vehicles together
    on one common dashboard.
14. **Vehicle-wise progress:** Show inspection progress for every
    vehicle, including completed and pending checkpoints.
15. **Search and filters:** Provide search and filtering options based
    on:
    -   VIN / Vehicle Number
    -   Inspection date
    -   Checkpoint status
16. **Highlight issues:** Visually highlight **Not OK** and **Minor
    Issue** checkpoints so that users can identify them easily.

## 5. Multiple Users and Real-Time Access

17. **Individual user accounts:** Allow multiple users to log in using
    their own credentials.
18. **Parallel vehicle inspections:** Allow multiple users to inspect
    different vehicles simultaneously.
19. **Concurrent updates to one vehicle:** Allow different users to
    update different checkpoints belonging to the same vehicle at the
    same time.
20. **Real-time synchronization:** Automatically make every user's
    updates visible to all other authorized users in real time, without
    requiring a manual page refresh.
21. **Last-updated-by information:** Display the name of the person who
    last updated each checkpoint.
22. **Update timestamps:** Record the date and time of every checkpoint
    update.
23. **Live activity log:** Provide a live activity log showing who
    updated which VIN and which checkpoint.
24. **Prevent editing conflicts:** Prevent simultaneous editing
    conflicts and silent data overwriting. The application must handle
    concurrent updates safely and make conflicting changes visible
    rather than silently discarding or replacing data.

## 6. Data Management and Reporting

25. **Centralized storage:** Store all vehicle inspection records in one
    centralized database.
26. **Automatic saving:** Automatically save all inspection updates so
    that users do not need to perform a separate manual save operation
    and data is not lost.
27. **Update history:** Maintain the history of previous updates,
    including changes to checkpoint statuses and comments.
28. **Individual vehicle reports:** Allow users to generate and export
    an individual vehicle's inspection report in Excel and PDF formats.
29. **Consolidated reports:** Allow users to generate consolidated Excel
    reports covering multiple vehicles.
30. **Historical record retrieval:** Allow users to search for and
    retrieve historical inspection data at any time.

## 7. Technical and Application Requirements

31. **Responsive web application:** Develop a responsive web application
    that works on desktop computers, tablets and mobile devices.
32. **Real-time database synchronization:** Implement real-time
    synchronization so that updates made by one user are reflected for
    other users without manual refresh.
33. **Authentication and role-based access:** Provide secure user
    authentication and role-based access control.
34. **Backup and recovery:** Include automatic database backups and a
    data recovery mechanism.
35. **Checkpoint administration:** Allow administrators to add, modify
    or update the predefined checkpoints.
36. **Concurrent-use performance:** Ensure smooth performance when
    multiple vehicles and multiple users access and update the
    application simultaneously.

## 8. Overall Expected Functionality

The application must bring the complete assembly-line inspection process
into one centralized system.

-   Multiple users must be able to work at the same time.
-   Multiple VINs must be available for parallel inspection.
-   Every VIN must have its own inspection sheet containing 54
    checkpoints.
-   Each checkpoint must support a status, comments and, where
    applicable, a measurement value.
-   Changes must be saved automatically and synchronized in real time.
-   Users must be able to see who made each update and when it was made.
-   Inspection history must be retained and searchable.
-   Vehicle-wise and consolidated Excel / PDF reports must be available.

### Expected high-level workflow

1.  A user logs in with their individual credentials.
2.  The user enters a VIN or selects an existing vehicle from the common
    dashboard.
3.  The application opens the vehicle's inspection sheet with all 54
    checkpoints.
4.  The user selects a status and enters the required comments and
    optional measurement values for a checkpoint.
5.  The application validates the entry and saves the update
    automatically.
6.  The update, including the user name and timestamp, becomes visible
    to other users in real time.
7.  The dashboard reflects the latest inspection progress and highlights
    issues.
8.  Users can review the activity and historical records or export
    individual and consolidated reports.

## 9. Most Important Requirement

**Multiple vehicles must be inspected in parallel by multiple users,
with every update instantly visible to everyone who has access to the
relevant inspection records.**

All 54 checkpoints, comments, measurements, user details, timestamps and
update history must be maintained in one centralized system for future
tracking and reference.

The application must therefore provide reliable concurrent access,
real-time synchronization, automatic saving and protection against
silent data overwriting.
