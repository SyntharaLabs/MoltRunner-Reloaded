/**
 * MoltRunner Mainnet Deployment Script
 * 
 * This script deploys everything needed for MoltRunner on X1 Mainnet:
 * 1. Creates X1X token with metadata
 * 2. Initializes game state
 * 3. Transfers mint authority to state PDA
 * 
 * Prerequisites:
 * - Program already deployed to mainnet (anchor deploy)
 * - Wallet with XN for fees
 * - Metaplex CLI or @metaplex-foundation/js installed
 */

import { Connection, PublicKey, Keypair, Transaction, sendAndConfirmTransaction, SystemProgram } from "@solana/web3.js";
import { 
  createMint, 
  getOrCreateAssociatedTokenAccount,
  setAuthority,
  AuthorityType,
  TOKEN_PROGRAM_ID 
} from "@solana/spl-token";
import { createCreateMetadataAccountV3Instruction } from "@metaplex-foundation/mpl-token-metadata";
import fs from "fs";
import path from "path";

// ============================================
// CONFIGURATION - UPDATE THESE BEFORE RUNNING
// ============================================

const CONFIG = {
  // X1 Mainnet RPC
  rpcUrl: "https://rpc.x1.xyz",
  
  // Your deployed program ID (from anchor deploy)
  programId: "REPLACE_WITH_YOUR_MAINNET_PROGRAM_ID",
  
  // Real AGI token on X1 Mainnet
  agiMint: "7SXmUpcBGSAwW5LmtzQVF9jHswZ7xzmdKqWa4nDgL3ER",
  
  // Token metadata
  tokenName: "X1X",
  tokenSymbol: "X1X",
  metadataUri: "https://moltrunner.vercel.app/x1x-metadata.json",
  
  // Game parameters (in smallest units, 9 decimals)
  burnPerJump: 100_000_000n,      // 0.1 AGI (9 decimals)
  mintPerJump: 1_000_000_000n,    // 1 X1X (9 decimals)
  maxSupply: 18_400_000_000_000_000_000n, // 18.4 billion X1X
  curveStartBurn: 100_000_000_000_000n,   // 100,000 AGI
  minRateScaled: 300_000n,        // 0.3 (scaled by 1M)
};

// Metaplex Token Metadata Program
const TOKEN_METADATA_PROGRAM_ID = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");

async function main() {
  console.log("╔════════════════════════════════════════════╗");
  console.log("║   🚀 MOLTRUNNER MAINNET DEPLOYMENT 🚀      ║");
  console.log("╚════════════════════════════════════════════╝\n");

  // Load wallet
  const walletPath = process.env.WALLET_PATH || path.join(process.env.HOME, ".config/solana/id.json");
  const walletKeypair = Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(fs.readFileSync(walletPath, "utf-8")))
  );
  console.log("Wallet:", walletKeypair.publicKey.toString());

  // Connect to mainnet
  const connection = new Connection(CONFIG.rpcUrl, "confirmed");
  const balance = await connection.getBalance(walletKeypair.publicKey);
  console.log("Balance:", balance / 1e9, "XN\n");

  if (balance < 0.1 * 1e9) {
    throw new Error("Insufficient balance! Need at least 0.1 XN for deployment.");
  }

  // ===== STEP 1: Create X1X Token =====
  console.log("📌 Step 1: Creating X1X Token...");
  
  const x1xMint = await createMint(
    connection,
    walletKeypair,
    walletKeypair.publicKey, // mint authority (will transfer later)
    null, // freeze authority
    9, // decimals
    undefined,
    undefined,
    TOKEN_PROGRAM_ID
  );
  console.log("   X1X Mint:", x1xMint.toString());

  // ===== STEP 2: Add Token Metadata =====
  console.log("\n📌 Step 2: Adding Token Metadata...");
  
  const [metadataPda] = PublicKey.findProgramAddressSync(
    [
      Buffer.from("metadata"),
      TOKEN_METADATA_PROGRAM_ID.toBuffer(),
      x1xMint.toBuffer(),
    ],
    TOKEN_METADATA_PROGRAM_ID
  );
  
  const metadataData = {
    name: CONFIG.tokenName,
    symbol: CONFIG.tokenSymbol,
    uri: CONFIG.metadataUri,
    sellerFeeBasisPoints: 0,
    creators: null,
    collection: null,
    uses: null,
  };

  const createMetadataIx = createCreateMetadataAccountV3Instruction(
    {
      metadata: metadataPda,
      mint: x1xMint,
      mintAuthority: walletKeypair.publicKey,
      payer: walletKeypair.publicKey,
      updateAuthority: walletKeypair.publicKey,
    },
    {
      createMetadataAccountArgsV3: {
        data: metadataData,
        isMutable: true,
        collectionDetails: null,
      },
    }
  );

  const metadataTx = new Transaction().add(createMetadataIx);
  await sendAndConfirmTransaction(connection, metadataTx, [walletKeypair]);
  console.log("   Metadata PDA:", metadataPda.toString());

  // ===== STEP 3: Derive State PDA =====
  console.log("\n📌 Step 3: Deriving State PDA...");
  
  const programId = new PublicKey(CONFIG.programId);
  const agiMint = new PublicKey(CONFIG.agiMint);
  
  const [statePda, stateBump] = PublicKey.findProgramAddressSync(
    [Buffer.from("state"), agiMint.toBuffer(), x1xMint.toBuffer()],
    programId
  );
  console.log("   State PDA:", statePda.toString());

  // ===== STEP 4: Initialize Game State =====
  console.log("\n📌 Step 4: Initializing Game State...");
  
  // Build initialize instruction
  const discriminator = Buffer.from([175, 175, 109, 31, 13, 152, 155, 237]); // initialize discriminator
  const initData = Buffer.alloc(8 + 8 + 8 + 8 + 8 + 8);
  discriminator.copy(initData, 0);
  initData.writeBigUInt64LE(CONFIG.burnPerJump, 8);
  initData.writeBigUInt64LE(CONFIG.mintPerJump, 16);
  initData.writeBigUInt64LE(CONFIG.maxSupply, 24);
  initData.writeBigUInt64LE(CONFIG.curveStartBurn, 32);
  initData.writeBigUInt64LE(CONFIG.minRateScaled, 40);

  const initIx = {
    programId,
    keys: [
      { pubkey: statePda, isSigner: false, isWritable: true },
      { pubkey: walletKeypair.publicKey, isSigner: true, isWritable: true },
      { pubkey: agiMint, isSigner: false, isWritable: false },
      { pubkey: x1xMint, isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: initData,
  };

  const initTx = new Transaction().add(initIx);
  await sendAndConfirmTransaction(connection, initTx, [walletKeypair]);
  console.log("   State initialized!");

  // ===== STEP 5: Transfer Mint Authority to State PDA =====
  console.log("\n📌 Step 5: Transferring Mint Authority...");
  
  await setAuthority(
    connection,
    walletKeypair,
    x1xMint,
    walletKeypair,
    AuthorityType.MintTokens,
    statePda
  );
  console.log("   Mint authority transferred to State PDA!");

  // ===== DONE =====
  console.log("\n╔════════════════════════════════════════════╗");
  console.log("║          ✅ DEPLOYMENT COMPLETE! ✅         ║");
  console.log("╠════════════════════════════════════════════╣");
  console.log("║  Program ID:   " + CONFIG.programId.slice(0, 20) + "...  ║");
  console.log("║  X1X Mint:     " + x1xMint.toString().slice(0, 20) + "...  ║");
  console.log("║  State PDA:    " + statePda.toString().slice(0, 20) + "...  ║");
  console.log("║  AGI Mint:     " + CONFIG.agiMint.slice(0, 20) + "...  ║");
  console.log("╚════════════════════════════════════════════╝");
  
  console.log("\n📝 Update config.js with these values:");
  console.log(`
export const CONFIG = {
  rpcUrl: "${CONFIG.rpcUrl}",
  networkName: "X1 Mainnet",
  mode: "live",
  agiMint: "${CONFIG.agiMint}",
  x1xMint: "${x1xMint.toString()}",
  gameProgramId: "${CONFIG.programId}",
  burnPerJump: 0.1,
  mintPerJump: 1.0,
  curveStartAgi: 100000,
  minRateFloor: 0.3,
};
`);
}

main().catch(console.error);
