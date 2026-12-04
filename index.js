import express from "express";
import cors from "cors";
import "dotenv/config";
import { MongoClient } from "mongodb";

const app = express();
app.use(cors()) ;
app.use(express.json());
const port = process.env.PORT || 8000;;


const client = new MongoClient(process.env.MONGODB_URI);

export async function connectToMongoDB() {
  try {
    await client.connect();
    console.log("You successfully connected to MongoDB!");
    return client;
  } catch (err) {
    console.dir(err);
  }
}



const mongoClient = await connectToMongoDB();
const db = mongoClient.db("BookNook");
const booksCollection = db.collection("books");
const borrowsCollection = db.collection("borrows");

// 1. GET /books — get all books (public, newest first)
    app.get("/books", async (req, res) => {
      const books = await booksCollection
        .find()
        .sort({ createdAt: -1 })
        .toArray();
      res.send(books);
    });
    
app.get("/", (req, res) => {
  res.send("Hello World from PH..");
});

app.listen(port, () => {
  console.log(`Example app listening on port ${port}`);
});
