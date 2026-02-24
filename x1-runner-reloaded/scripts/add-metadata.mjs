import { Connection, Keypair, PublicKey, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import pkg from "@metaplex-foundation/mpl-token-metadata";
import fs from "fs";
import path from "path";

const { createCreateMetadataAccountV3Instruction } = pkg;
const METADATA_PROGRAM_ID = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");

const connection = new Connection("https://rpc.mainnet.x1.xyz", "confirmed");
const walletPath = path.join(process.env.HOME, ".config/solana/x1-wallet.json");
const wallet = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(walletPath, "utf-8"))));

const x1xMint = new PublicKey("FBbsu9yUn4R8fe5Ai7FyrspvkALZv9X4A4EYnqsM5ZMd");

console.log("Adding metadata to X1X:", x1xMint.toString());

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
