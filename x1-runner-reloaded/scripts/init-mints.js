import { Connection, Keypair, PublicKey, clusterApiUrl } from "@solana/web3.js";
import {
  createMint,
  getOrCreateAssociatedTokenAccount,
  mintTo,
  setAuthority,
  AuthorityType,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import fs from "node:fs";
import path from "node:path";

const RPC = "https://rpc.testnet.x1.xyz";
const AGI_DECIMALS = Number(process.env.AGI_DECIMALS ?? 9);
const AIRDROP_AGI = Number(process.env.AIRDROP_AGI ?? 5000); // test mint amount
const USER_WALLET = process.env.USER_WALLET;

if (!USER_WALLET) {
  console.error("Set USER_WALLET env to the test wallet address.");
  process.exit(1);
}

const payerPath = process.env.SOLANA_WALLET || path.join(process.env.HOME, ".config/solana/id.json");
const payer = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(payerPath, "utf8"))));

const connection = new Connection(RPC, "confirmed");

const userPubkey = new PublicKey(USER_WALLET);

console.log("Creating test AGI mint...");
const agiMint = await createMint(
  connection,
  payer,
  payer.publicKey,
  null,
  AGI_DECIMALS
);

console.log("Creating test X1X mint (9 decimals, 0 supply)...");
const x1xMint = await createMint(
  connection,
  payer,
  payer.publicKey,
  null,
  9
);

console.log("Minting test AGI to user...");
const userAgiAta = await getOrCreateAssociatedTokenAccount(
  connection,
  payer,
  agiMint,
  userPubkey
);

await mintTo(
  connection,
  payer,
  agiMint,
  userAgiAta.address,
  payer,
  BigInt(Math.round(AIRDROP_AGI * Math.pow(10, AGI_DECIMALS)))
);

const out = {
  agiMint: agiMint.toBase58(),
  x1xMint: x1xMint.toBase58(),
  agiDecimals: AGI_DECIMALS,
  x1xDecimals: 9,
  rpc: RPC,
};

fs.writeFileSync(path.join(process.cwd(), "config.json"), JSON.stringify(out, null, 2));
console.log("\nSaved config.json:");
console.log(out);

console.log("\nNext steps:");
console.log("- Deploy Anchor program");
console.log("- Set X1X mint authority to program PDA after deploy");
