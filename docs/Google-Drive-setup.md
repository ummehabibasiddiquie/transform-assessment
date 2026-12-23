# Google Drive setup for candidate files

The Candidate Assessment Tool can copy a Google Sheet or Google Doc template into a separate file for each candidate. Credentials stay in the environment configuration.

## 1. Create a Google Cloud project

1. Open [Google Cloud Console](https://console.cloud.google.com/).
2. Create a project, or select the project that will own the candidate files.
3. Open **APIs & Services → Library**.
4. Enable **Google Drive API**.

## 2. Create a service account

1. Open **IAM & Admin → Service Accounts**.
2. Create a service account, for example `candidate-files`.
3. Open the service account and choose **Keys → Add key → Create new key → JSON**.
4. Download the JSON key and keep it private. Do not commit it.

## 3. Create and share the Drive folder

1. In Google Drive, create a folder for candidate files, for example `CAT candidate files`.
2. Share that folder with the service account email from the JSON key (`client_email`).
3. Give the service account **Editor** access.
4. Copy the folder ID from the folder URL. It is the part after `/folders/`.

Use a shared drive if the organisation requires files to belong to the organisation. Share that shared drive or its folder with the service account as **Content manager**.

A service account in a personal Google account has no storage quota of its own. In that case, put the folder in a shared drive, or use a Workspace service account that can create files in the shared folder.

## 4. Share each template with the service account

Share every Google Sheet or Google Doc template with the service account email, with at least **Viewer** access. The template link must point to a file the service account can read.

## 5. Add the environment values

Add these values to `.env` locally, and to the hosting environment variables when the app is deployed:

```
GOOGLE_SERVICE_ACCOUNT_EMAIL="client_email from the JSON key"
GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY="private_key from the JSON key"
GOOGLE_DRIVE_FOLDER_ID="folder id"
```

Keep the private key on one line and write line breaks as `\n`. Restart the app after changing these values.

## 6. Attach the template

On the role’s **Add assessment** form, upload the Excel as before and paste the Google Sheet or Doc link in **Google Sheet or Doc template link**. An existing assessment can receive the link from its **Open** page.

## What happens for a candidate

- When the candidate starts the paper, the app copies the template into the Drive folder.
- The copy is named with the candidate, the role, and the India date and time.
- The candidate paper shows the link with edit access.
- On submit, or after the paper’s time has run out, the file is set to view-only.
- The saved link appears on the candidate record.

If the Google credentials are missing, the online paper continues as before and no Drive copy is created.
