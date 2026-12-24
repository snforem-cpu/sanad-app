import { Account, Client } from "appwrite";

const endpoint = "https://fra.cloud.appwrite.io/v1";
const projectId = "6b2d2fbc00318dc7526e";

export const appwriteClient = new Client()
  .setEndpoint(endpoint)
  .setProject(projectId);

export const appwriteAccount = new Account(appwriteClient);
