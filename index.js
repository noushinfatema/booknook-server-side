import "dotenv/config";
import express from "express";
import cors from "cors";
import jwt from "jsonwebtoken";
import { MongoClient, ServerApiVersion, ObjectId } from "mongodb";

const app = express();
const port = process.env.PORT || 8000;

app.use(
  cors({
    origin: process.env.CLIENT_URL || "http://localhost:3000",
    credentials: true,
  })
);
app.use(express.json());

// Middleware: Verify JWT Token
const verifyToken = (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).send({ message: "Unauthorized access: No token" });
  }

  const token = authHeader.split(" ")[1];
  jwt.verify(token, process.env.JWT_SECRET, (err, decoded) => {
    if (err) {
      return res.status(401).send({ message: "Unauthorized access: Invalid token" });
    }
    req.user = decoded; // { email: ... }
    next();
  });
};

const client = new MongoClient(process.env.MONGODB_URI, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  },
});

async function run() {
  try {
    const db = client.db("bookNookDB");
    const booksCollection = db.collection("books");
    const borrowsCollection = db.collection("borrows");

    // Issue JWT Token when user logs in on Next.js
    app.post("/jwt", (req, res) => {
      const { email } = req.body;
      if (!email) {
        return res.status(400).send({ message: "Email is required" });
      }
      const token = jwt.sign({ email }, process.env.JWT_SECRET, {
        expiresIn: "7d",
      });
      res.send({ token });
    });

    // 1. GET /books — get all books (public, newest first)
    app.get("/books", async (req, res) => {
      const books = await booksCollection
        .find()
        .sort({ createdAt: -1 })
        .toArray();
      res.send(books);
    });

    // 2. GET /books/:id — get one book (private)
    app.get("/books/:id", verifyToken, async (req, res) => {
      const { id } = req.params;
      if (!ObjectId.isValid(id)) {
        return res.status(400).send({ message: "Invalid Book ID" });
      }
      const book = await booksCollection.findOne({ _id: new ObjectId(id) });
      if (!book) return res.status(404).send({ message: "Book not found" });
      res.send(book);
    });

    // 3. POST /books — add a book with totalCopies & availableCopies (private)
    app.post("/books", verifyToken, async (req, res) => {
      const totalCopies = Number(req.body.totalCopies) || 1;
      const bookData = {
        ...req.body,
        totalCopies,
        availableCopies: totalCopies,
        createdAt: new Date().toISOString(),
      };
      const result = await booksCollection.insertOne(bookData);
      res.status(201).send(result);
    });

    // 4. PATCH /books/:id — update a book (private)
    app.patch("/books/:id", verifyToken, async (req, res) => {
      const { id } = req.params;
      const updatedFields = { ...req.body };
      delete updatedFields._id;

      if (updatedFields.totalCopies !== undefined) {
        updatedFields.totalCopies = Number(updatedFields.totalCopies);
      }

      const result = await booksCollection.updateOne(
        { _id: new ObjectId(id), userEmail: req.user.email },
        { $set: updatedFields }
      );
      res.send(result);
    });

    // 5. DELETE /books/:id — delete a book (private)
    app.delete("/books/:id", verifyToken, async (req, res) => {
      const { id } = req.params;
      const result = await booksCollection.deleteOne({
        _id: new ObjectId(id),
        userEmail: req.user.email,
      });
      res.send(result);
    });

    // 6. POST /borrows — borrow a book (No Double Borrow + $inc -1 copies)
    app.post("/borrows", verifyToken, async (req, res) => {
      const { bookId, bookTitle, bookImage, borrowDate, returnDate } = req.body;
      const userEmail = req.user.email;

      // Challenge 2: Prevent borrowing the same book twice at the same time
      const alreadyBorrowed = await borrowsCollection.findOne({
        bookId,
        userEmail,
      });
      if (alreadyBorrowed) {
        return res
          .status(400)
          .send({ message: "You have already borrowed this book!" });
      }

      // Challenge 1: Check available copies before borrowing
      const book = await booksCollection.findOne({ _id: new ObjectId(bookId) });
      if (!book || (book.availableCopies ?? book.totalCopies ?? 0) <= 0) {
        return res
          .status(400)
          .send({ message: "No copies available to borrow." });
      }

      // Insert borrow record
      const borrowResult = await borrowsCollection.insertOne({
        bookId,
        bookTitle,
        bookImage,
        userEmail,
        borrowDate,
        returnDate,
      });

      // Decrease availableCopies by 1 using $inc
      await booksCollection.updateOne(
        { _id: new ObjectId(bookId) },
        { $inc: { availableCopies: -1 } }
      );

      res.status(201).send(borrowResult);
    });

    // 7. GET /borrows — get borrows of logged-in user (private)
    app.get("/borrows", verifyToken, async (req, res) => {
      const borrows = await borrowsCollection
        .find({ userEmail: req.user.email })
        .sort({ _id: -1 })
        .toArray();
      res.send(borrows);
    });

    // 8. DELETE /borrows/:id — return a book & increase copies by 1 with $inc
    app.delete("/borrows/:id", verifyToken, async (req, res) => {
      const { id } = req.params;

      const borrowRecord = await borrowsCollection.findOne({
        _id: new ObjectId(id),
        userEmail: req.user.email,
      });

      if (!borrowRecord) {
        return res.status(404).send({ message: "Borrow record not found" });
      }

      const deleteResult = await borrowsCollection.deleteOne({
        _id: new ObjectId(id),
        userEmail: req.user.email,
      });

      // Increase availableCopies by 1 using $inc
      if (deleteResult.deletedCount > 0 && borrowRecord.bookId) {
        await booksCollection.updateOne(
          { _id: new ObjectId(borrowRecord.bookId) },
          { $inc: { availableCopies: 1 } }
        );
      }

      res.send(deleteResult);
    });

    app.get("/", (req, res) => {
      res.send("BookNook Server is running on port 8000!");
    });
  } finally {
   
  }
}
run().catch(console.dir);

app.listen(port, () => {
  console.log(`BookNook server listening on port ${port}`);
});