const { default: mongoose } = require("mongoose");
const savedSearches = require("../models/SavedSearch");
const logException = require("../utils/logException.js");

const create = async (req, res) => {
    try {
        const { name, searches, source } = req.body;
        const userId = req.user._id;

        // Validate input
        if (!name || typeof name !== 'string' || !source) {
            return res.status(400).json({ 
                success: false,
                error: 'Valid search name and source is required' 
            });
        }

        if (!searches || !Array.isArray(searches) || searches.length === 0) {
            return res.status(400).json({ 
                success: false,
                error: 'At least one search criteria is required' 
            });
        }

        // Additional validation for searches array
        const invalidSearches = searches.filter(search => 
            typeof search !== 'object' || 
            Array.isArray(search) || 
            Object.keys(search).length === 0
        );

        if (invalidSearches.length > 0) {
            return res.status(400).json({
                success: false,
                error: 'Each search must be a non-empty object',
                invalidSearches
            });
        }

        // Create the saved search
        const savedSearch = new savedSearches({
            name,
            source,
            searches: searches.map(search => ({
                ...search,
                _id: new mongoose.Types.ObjectId() // Add unique ID for each search
            })),
            userId
        });

        await savedSearch.save();

        res.status(201).json({
            success: true,
            data: savedSearch
        });
    } catch (error) {
        console.error('Error creating saved search:', error);
        await logException({
         url: req.originalUrl,
         request: req.body,
         func: "create saved search",   // hardcoded function name/message
         clientEmail: req.user.email || "",
         adminId:req.user?.role === "admin"
      ? req.user?.id
      : req.user?.adminId,
         plan: req.user.planName,
         error: error,
       })
        res.status(500).json({
            success: false,
            error: 'Server error while creating saved search',
            details: process.env.NODE_ENV === 'development' ? error.message : undefined
        });
    }
};

const get = async (req, res) => {
    try {
      const page = parseInt(req.query.page) || 1; // default page 1
      const limit = 4; // 3 saved searches per page
      const skip = (page - 1) * limit;
      const { source } = req.params; // Get source from params (company/people/etc)
  
      // Base query - always filter by user ID
      const baseQuery = { userId: req.user.id };
      
      // Add source filter if provided
      if (source) {
        baseQuery.source = source;
      }
      console.log(baseQuery,"base query")
      // Execute both queries in parallel for better performance
      const [getSavedSearches, total] = await Promise.all([
        savedSearches
          .find(baseQuery)
          .skip(skip)
          .limit(limit)
          .sort({ createdAt: -1 })
          .exec(),
        savedSearches.countDocuments(baseQuery).exec()
      ]);
     
      res.status(200).json({
        success: true,
        message: "Saved searches fetched successfully",
        data: getSavedSearches,
        currentPage: page,
        totalPages: Math.ceil(total / limit),
        totalItems: total,
        source: source || 'all' // Return which source was filtered (if any)
      });
  
    } catch (error) {
      console.error('Error fetching saved searches:', error);
      await logException({
         url: req.originalUrl,
         request: req.body,
         func: "get saved searches",   // hardcoded function name/message
         clientEmail: req.user.email || "",
         adminId:req.user?.role === "admin"
      ? req.user?.id
      : req.user?.adminId,
         plan: req.user.planName,
         error: error,
       })
      res.status(500).json({
        success: false,
        message: 'Server error while fetching saved searches',
        error: error.message
      });
    }
  };

const update = async (req, res) => {
    try {
        const { parentId, searchId } = req.params;
        const updateData = req.body;
        const userId = req.user.id;

        // Validate update data
        if (!updateData || typeof updateData !== 'object' || Array.isArray(updateData)) {
            return res.status(400).json({ 
                success: false,
                error: 'Update data must be a non-empty object' 
            });
        }

        // Convert ids to ObjectId
        const parentObjectId = mongoose.Types.ObjectId(parentId);
        const searchObjectId = mongoose.Types.ObjectId(searchId);

        // Build the dynamic update object
        const updateObject = {};
        for (const key in updateData) {
            updateObject[`searches.$.${key}`] = updateData[key];
        }
        updateObject['updatedAt'] = new Date(); // Update timestamp for parent doc

        // Perform the update
        const result = await savedSearches.findOneAndUpdate(
            {
                _id: parentObjectId,
                userId: userId,
                "searches._id": searchObjectId
            },
            { 
                $set: updateObject 
            },
            {
                new: true
            }
        );

        if (!result) {
            return res.status(404).json({ 
                success: false,
                error: 'Search not found or no permission' 
            });
        }

        // Find the updated search item
        const updatedSearch = result.searches.find(s => s._id.toString() === searchId);

        res.status(200).json({
            success: true,
            data: updatedSearch
        });

    } catch (error) {
        console.error('Update error:', error);
        await logException({
         url: req.originalUrl,
         request: req.body,
         func: "update saved search",   // hardcoded function name/message
         clientEmail: req.user.email || "",
         adminId:req.user?.role === "admin"
      ? req.user?.id
      : req.user?.adminId,
         plan: req.user.planName,
         error: error,
       })
        res.status(500).json({
            success: false,
            error: 'Server error while updating search',
            message: error.message
        });
    }
};

const remove = async (req, res) => {
    try {
        const { parentId, searchId } = req.params;
        const userId = req.user.id;

        // Convert ids to ObjectId
        const parentObjectId = mongoose.Types.ObjectId(parentId);
        const searchObjectId = mongoose.Types.ObjectId(searchId);

        // Perform the update: $pull removes from array
        const result = await savedSearches.findOneAndUpdate(
            {
                _id: parentObjectId,
                userId: userId
            },
            {
                $pull: {
                    searches: { _id: searchObjectId }
                },
                $set: {
                    updatedAt: new Date()
                }
            },
            {
                new: true
            }
        );

        if (!result) {
            return res.status(404).json({
                success: false,
                error: 'Saved search not found or no permission'
            });
        }

        res.status(200).json({
            success: true,
            message: 'Search deleted successfully',
            data: result.searches // Optional: return the remaining searches
        });

    } catch (error) {
        console.error('Delete error:', error);
        await logException({
         url: req.originalUrl,
         request: req.body,
         func: "delete saved search",   // hardcoded function name/message
         clientEmail: req.user.email || "",
         adminId:req.user?.role === "admin"
      ? req.user?.id
      : req.user?.adminId,
         plan: req.user.planName,
         error: error,
       })
        res.status(500).json({
            success: false,
            error: 'Server error while deleting search',
            message: error.message
        });
    }
};

const updateParentSavedSearchName = async (req, res) => {
    try {
        const { parentId } = req.params;
        const { name } = req.body; // New name for the saved search
        const userId = req.user.id;

        // Validate the new name
        if (!name || typeof name !== 'string' || name.trim() === '') {
            return res.status(400).json({
                success: false,
                error: 'Valid search name is required'
            });
        }

        // Convert id to ObjectId
        const parentObjectId = mongoose.Types.ObjectId(parentId);

        // Perform the update
        const updatedSearch = await savedSearches.findOneAndUpdate(
            {
                _id: parentObjectId,
                userId: userId
            },
            {
                $set: { name: name.trim() }
            },
            {
                new: true, // Return the updated document
                runValidators: true // Run schema validators
            }
        );

        if (!updatedSearch) {
            return res.status(404).json({
                success: false,
                error: 'Saved search not found or no permission'
            });
        }

        res.status(200).json({
            success: true,
            message: 'Saved search name updated successfully',
            data: updatedSearch
        });

    } catch (error) {
        console.error('Update parent search name error:', error);
        await logException({
         url: req.originalUrl,
         request: req.body,
         func: "update parent saved search",   // hardcoded function name/message
         clientEmail: req.user.email || "",
         adminId:req.user?.role === "admin"
      ? req.user?.id
      : req.user?.adminId,
         plan: req.user.planName,
         error: error,
       })
        res.status(500).json({
            success: false,
            error: 'Server error while updating saved search name',
            message: error.message
        });
    }
};
const deleteParentSavedSearch = async (req, res) => {
    try {
        const { parentId } = req.params;
        const userId = req.user.id;

        // Convert id to ObjectId
        const parentObjectId = mongoose.Types.ObjectId(parentId);

        // Perform the delete
        const result = await savedSearches.findOneAndDelete({
            _id: parentObjectId,
            userId: userId
        });

        if (!result) {
            return res.status(404).json({
                success: false,
                error: 'Saved search not found or no permission'
            });
        }

        res.status(200).json({
            success: true,
            message: 'Saved search deleted successfully'
        });

    } catch (error) {
        console.error('Delete parent error:', error);
        await logException({
         url: req.originalUrl,
         request: req.body,
         func: "delete parent saved search",   // hardcoded function name/message
         clientEmail: req.user.email || "",
         adminId:req.user?.role === "admin"
      ? req.user?.id
      : req.user?.adminId,
         plan: req.user.planName,
         error: error,
       })
        res.status(500).json({
            success: false,
            error: 'Server error while deleting saved search',
            message: error.message
        });
    }
};
  
  

module.exports = {create, get, update, remove, deleteParentSavedSearch, updateParentSavedSearchName}