import { Connection, Keypair, PublicKey, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { createMint, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import pkg from "@metaplex-foundation/mpl-token-metadata";
const { createCreateMetadataAccountV3Instruction, PROGRAM_ID: METADATA_PROGRAM_ID } = pkg;
import fs from "fs";
import path from "path";

const connection = new Connection("https://rpc.mainnet.x1.xyz", "confirmed");
const walletPath = path.join(process.env.HOME, ".config/solana/x1-wallet.json");
const wallet = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(walletPath, "utf-8"))));

console.log("Wallet:", wallet.publicKey.toString());
console.log("Creating X1X token on mainnet...");

// Create X1X mint
const x1xMint = await createMint(
  connection,
  wallet,
  wallet.publicKey,  // mint authority (will transfer to PDA)
  null,              // freeze authority
  9,                 // decimals
  undefined,
  { commitment: "confirmed" },
  TOKEN_PROGRAM_ID
);

console.log("X1X Mint created:", x1xMint.toString());

// Add Metaplex metadata
const [metadataPDA] = PublicKey.findProgramAddressSync(
  [Buffer.from("metadata"), METADATA_PROGRAM_ID.toBuffer(), x1xMint.toBuffer()],
  METADATA_PROGRAM_ID
);

const metadataData = {
  name: "X1X",
  symbol: "X1X",
  uri: "https://moltrunner.vercel.app/x1x-metadata.json",
  sellerFeeBasisPoints: 0,
  creators: null,
  collection: null,
  uses: null,
};

const createMetadataIx = createCreateMetadataAccountV3Instruction(
  {
    metadata: metadataPDA,
    mint: x1xMint,
    mintAuthority: wallet.publicKey,
    payer: wallet.publicKey,
    updateAuthority: wallet.publicKey,
  },
  {
    createMetadataAccountArgsV3: {
      data: metadataData,
      isMutable: true,
      collectionDetails: null,
    },
  }
);

const tx = new Transaction().add(createMetadataIx);
const sig = await sendAndConfirmTransaction(connection, tx, [wallet]);
console.log("Metadata added:", sig);

console.log("\n=== X1X TOKEN CREATED ===");
console.log("X1X_MINT=" + x1xMint.toString());
